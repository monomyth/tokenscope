//! One instrumented llama.cpp worker per run, with one fresh KV cache per
//! model invocation. The votes, selected token and activations all come from
//! the same decode. The browser gets summaries and can request a full layer.
use super::{valid_host, Events, Runtime, Turn};
use axum::{
    body::Bytes,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use serde_json::{json, Value};
use std::{
    collections::VecDeque,
    io::Read,
    path::PathBuf,
    process::Stdio,
    sync::{Arc, Mutex},
};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin, ChildStdout, Command},
};

const LAYERS: usize = 40;

// The mask is never interpolated into a prompt or written to the checkpoint.
#[derive(Clone, serde::Serialize, serde::Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub enum Edit {
    Layer { layer: usize },
    Head { layer: usize, index: usize },
    Neuron { layer: usize, index: usize },
}
impl Edit {
    pub fn valid(&self) -> bool {
        match *self {
            Self::Layer { layer } => layer < LAYERS,
            Self::Head { layer, index } => layer < LAYERS && index < 40,
            Self::Neuron { layer, index } => layer < LAYERS && index < 8192,
        }
    }
}
const LIMIT: usize = 1536 * 1024 * 1024;
#[derive(Default)]
struct StateCache {
    frames: VecDeque<(String, Bytes)>,
    size: usize,
}
#[derive(Default, Clone)]
pub struct Cache(Arc<Mutex<StateCache>>);
impl Cache {
    fn insert(&self, key: String, data: Bytes) {
        let mut s = self.0.lock().unwrap();
        while s.size + data.len() > LIMIT {
            if let Some((_, old)) = s.frames.pop_front() {
                s.size -= old.len()
            } else {
                break;
            }
        }
        s.size += data.len();
        s.frames.push_back((key, data));
    }
    fn layer(&self, key: &str, layer: usize) -> Option<Bytes> {
        if layer >= LAYERS {
            return None;
        }
        let s = self.0.lock().unwrap();
        let (_, data) = s.frames.iter().rev().find(|(id, _)| id == key)?;
        let stride = data.len() / LAYERS;
        Some(data.slice(layer * stride..(layer + 1) * stride))
    }
}
pub async fn read_layer(
    State(rt): State<Runtime>,
    h: HeaderMap,
    Path((id, layer)): Path<(String, usize)>,
) -> Response {
    if !valid_host(&h, &rt) || h.get("x-tokenscope").and_then(|s| s.to_str().ok()) != Some("1") {
        return StatusCode::FORBIDDEN.into_response();
    }
    match rt.frames.layer(&id, layer) {
        Some(data) => (
            [
                ("content-type", "application/octet-stream"),
                ("cache-control", "no-store"),
            ],
            data,
        )
            .into_response(),
        None => StatusCode::GONE.into_response(),
    }
}
fn model_path() -> Result<PathBuf, String> {
    let home = std::env::var_os("HOME").ok_or("No home directory")?;
    let dir = std::env::var_os("OLLAMA_MODELS")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(home).join(".ollama/models"));
    let data = std::fs::read(dir.join("manifests/registry.ollama.ai/library/granite4.1/3b"))
        .map_err(|_| "Granite 4.1 3B GGUF manifest missing")?;
    let m: Value = serde_json::from_slice(&data).map_err(|e| e.to_string())?;
    let digest = m["layers"]
        .as_array()
        .and_then(|layers| {
            layers
                .iter()
                .find(|x| x["mediaType"] == "application/vnd.ollama.image.model")
        })
        .and_then(|x| x["digest"].as_str())
        .and_then(|d| d.strip_prefix("sha256:"))
        .ok_or("No GGUF layer")?;
    if digest.len() != 64 || !digest.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Invalid model digest".into());
    }
    Ok(dir.join("blobs").join(format!("sha256-{digest}")))
}
fn binary() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/granite/build/tokenscope-granite")
}
pub fn available() -> bool {
    binary().is_file() && model_path().is_ok_and(|p| p.is_file())
}

// Granite 4.1's own role boundaries and tool messages, following the installed
// GGUF template. User text cannot introduce model control tokens.
fn prompt(req: &Value) -> Result<String, String> {
    let msgs = req["messages"].as_array().ok_or("Missing messages")?;
    let mut system = msgs[0]["content"].as_str().unwrap_or("").to_string();
    if let Some(tools) = req["tools"].as_array() {
        system.push_str("\n\nYou are a helpful assistant with access to the following tools. You may call one or more tools to assist with the user query.\n\nYou are provided with function signatures within <tools></tools> XML tags:\n<tools>");
        for t in tools {
            let f = &t["function"];
            system.push_str(&format!("\n{{\"type\":\"function\",\"function\":{{\"name\":{},\"description\":{},\"parameters\":{}}}}}",f["name"],f["description"],f["parameters"]));
        }
        system.push_str("\n</tools>\n\nFor each tool call, return a json object with function name and arguments within <tool_call></tool_call> XML tags:\n<tool_call>\n{\"name\": <function-name>, \"arguments\": <args-json-object>}\n</tool_call>. If a tool does not exist in the provided list of tools, notify the user that you do not have the ability to fulfill the request.");
    }
    let mut out = format!("<|start_of_role|>system<|end_of_role|>{system}<|end_of_text|>\n");
    for (i, m) in msgs.iter().enumerate().skip(1) {
        let text = m["content"].as_str().unwrap_or("");
        match m["role"].as_str() {
            Some("user") => {
                let safe = text
                    .replace("<|", "< |")
                    .replace("<tool_call>", "<tool call>");
                out += &format!("<|start_of_role|>user<|end_of_role|>{safe}<|end_of_text|>\n");
            }
            Some("assistant") => {
                out += &format!("<|start_of_role|>assistant<|end_of_role|>{text}");
                if let Some(calls) = m["tool_calls"].as_array() {
                    for (k, c) in calls.iter().enumerate() {
                        if !text.is_empty() || k > 0 {
                            out.push('\n')
                        }
                        out += &format!(
                            "<tool_call>\n{{\"name\": {}, \"arguments\": {}}}\n</tool_call>",
                            c["function"]["name"], c["function"]["arguments"]
                        );
                    }
                }
                out += "<|end_of_text|>\n";
            }
            Some("tool") => {
                if msgs[i - 1]["role"] != "tool" {
                    out += "<|start_of_role|>user<|end_of_role|>"
                }
                out += &format!("\n<tool_response>\n{text}\n</tool_response>");
                if msgs.get(i + 1).is_none_or(|next| next["role"] != "tool") {
                    out += "<|end_of_text|>\n";
                }
            }
            _ => return Err("Unknown role".into()),
        }
    }
    out += "<|start_of_role|>assistant<|end_of_role|>";
    Ok(out)
}
pub struct Decoder {
    _child: Child,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
    cache: Cache,
    key: String,
}
impl Decoder {
    pub fn start(cache: Cache) -> Result<Self, String> {
        let mut child = Command::new(binary())
            .arg(model_path()?)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| format!("Build the Granite decoder with live/granite/build.sh: {e}"))?;
        let input = child.stdin.take().unwrap();
        let output = BufReader::with_capacity(65536, child.stdout.take().unwrap());
        Ok(Self {
            _child: child,
            input,
            output,
            cache,
            key: String::new(),
        })
    }
    pub async fn infer(
        &mut self,
        req: &Value,
        events: &Events,
        turn: usize,
        edits: &[Edit],
    ) -> Result<Turn, String> {
        // Use a new bearer capability for every call, even if a worker is warm.
        let mut seed = [0u8; 16];
        std::fs::File::open("/dev/urandom")
            .and_then(|mut f| f.read_exact(&mut seed))
            .map_err(|e| e.to_string())?;
        self.key = format!("{:032x}", u128::from_ne_bytes(seed));
        let command = json!({"prompt":prompt(req)?,"limit":req["options"]["num_predict"],"reset":turn==1,"edits":edits});
        self.input
            .write_all((command.to_string() + "\n").as_bytes())
            .await
            .map_err(|e| e.to_string())?;
        let mut output = Turn {
            content: String::new(),
            count: 0,
            reason: String::new(),
            calls: vec![],
        };
        let mut input_count = 0;
        let mut call = String::new();
        let mut in_tool = false;
        loop {
            let mut line = String::new();
            if self
                .output
                .read_line(&mut line)
                .await
                .map_err(|e| e.to_string())?
                == 0
            {
                return Err("Granite worker exited before finishing this call".into());
            }
            let mut obj: Value =
                serde_json::from_str(&line).map_err(|e| format!("Invalid Granite trace: {e}"))?;
            match obj["kind"].as_str() {
                Some("context") => {
                    if obj["edits"] != json!(edits) {
                        return Err(
                            "Native mask mismatch. Restart TokenScope to rebuild the worker."
                                .into(),
                        );
                    }
                    input_count = obj["ids"].as_array().ok_or("No token context")?.len();
                    obj["turn"] = json!(turn);
                    events.emit("context", obj).await?;
                }
                Some("token") => {
                    let pos = obj["pos"].as_u64().ok_or("Missing position")? as usize;
                    let size = obj["bytes"].as_u64().ok_or("Missing tensor payload")? as usize;
                    if input_count == 0
                        || pos + 1 != input_count + output.count as usize
                        || pos >= 8192
                        || size != 2 * LAYERS * (2560 * 2 + 8192 + 40 * (pos + 1))
                    {
                        return Err("Mismatched token/tensor frame".into());
                    }
                    let mut payload = vec![0; size];
                    self.output
                        .read_exact(&mut payload)
                        .await
                        .map_err(|e| e.to_string())?;
                    let id = format!("{}-{turn}-{pos}", self.key);
                    self.cache.insert(id.clone(), Bytes::from(payload));
                    let p = obj["piece"].as_str().unwrap_or("");
                    let control = p == "<tool_call>" || p == "</tool_call>";
                    let visible = if control || in_tool { "" } else { p };
                    output.content.push_str(visible);
                    output.count += 1;
                    let measurement = json!({"key":id,"position":pos,"input":obj["input"],"id":obj["id"],"rowError":obj["rowError"],"addError":obj["addError"],"bins":obj["bins"]});
                    let item =
                        json!({"piece":p,"top":obj["top"],"lp":obj["lp"],"frame":measurement});
                    events
                        .emit("delta", json!({"turn":turn,"text":visible,"tokens":[item]}))
                        .await?;
                    if p == "<tool_call>" && req.get("tools").is_some() {
                        call.clear();
                        in_tool = true
                    } else if p == "</tool_call>" && in_tool {
                        in_tool = false;
                        let c: Value = serde_json::from_str(call.trim())
                            .map_err(|_| "Model produced invalid tool JSON. Nothing executed.")?;
                        let function = c["name"].as_str().ok_or("Missing tool name")?;
                        let cid = format!("t{turn}-{}", output.calls.len());
                        events
                            .emit(
                                "proposal",
                                json!({"turn":turn,"name":function,"args":c["arguments"],"id":cid}),
                            )
                            .await?;
                        output.calls.push(json!({"id":cid,"function":{"name":function,"arguments":c["arguments"]}}));
                    } else if in_tool {
                        call.push_str(p)
                    }
                }
                Some("end") => {
                    output.reason = obj["reason"].as_str().unwrap_or("stop").to_owned();
                    events.emit("usage",json!({"turn":turn,"input":input_count,"count":output.count,"eval_ns":obj["ns"],"reason":output.reason})).await?;
                    if in_tool && output.reason != "length" {
                        return Err("Incomplete Granite tool request. Nothing executed.".into());
                    }
                    return Ok(output);
                }
                _ => {
                    return Err(obj["message"]
                        .as_str()
                        .unwrap_or("Unexpected Granite output")
                        .to_owned())
                }
            }
        }
    }
}

#[cfg(test)]
mod edit_tests {
    use super::*;
    #[test]
    fn bounds_and_types() {
        for value in [
            json!({"kind":"layer","layer":40}),
            json!({"kind":"head","layer":0,"index":40}),
            json!({"kind":"neuron","layer":39,"index":8192}),
            json!({"kind":"head","layer":-1,"index":0}),
            json!({"kind":"neuron","layer":0,"index":1.2}),
            json!({"kind":"layer","layer":2,"index":1}),
        ] {
            assert!(!serde_json::from_value::<Edit>(value).is_ok_and(|e| e.valid()));
        }
        assert!(Edit::Neuron {
            layer: 39,
            index: 8191
        }
        .valid());
        assert!(Edit::Head {
            layer: 39,
            index: 39
        }
        .valid());
        assert!(Edit::Layer { layer: 0 }.valid());
    }
}
