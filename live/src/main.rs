// Loopback-only model host. Only the bundled HTML and two API routes exist.
use std::future::IntoFuture;
mod expression;
mod granite;
mod tools;
use axum::{
    body::{Body, Bytes},
    extract::{DefaultBodyLimit, State},
    http::{HeaderMap, StatusCode},
    response::{Html, IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use reqwest::{redirect::Policy, Client};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    convert::Infallible,
    process::Stdio,
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::{
    net::TcpListener,
    process::{Child, Command},
    sync::{mpsc, Semaphore},
};
use tokio_stream::wrappers::ReceiverStream;
use tools::{Session, GRANITE, VISION};

#[derive(Clone)]
struct Runtime {
    http: Client,
    url: String,
    host: String,
    gate: Arc<Semaphore>,
    frames: granite::Cache,
    warm: Arc<std::sync::Mutex<Option<granite::Decoder>>>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    topic: String,
    prompt: String,
    #[serde(default)]
    capture: bool,
    #[serde(default)]
    edits: Vec<granite::Edit>,
    #[serde(default)]
    image: Option<String>,
    #[serde(default = "initial_stock")]
    stock: i64,
    #[serde(default = "budget")]
    budget: usize,
}
fn initial_stock() -> i64 {
    2
}
fn budget() -> usize {
    5
}
struct Events {
    tx: mpsc::Sender<Result<Bytes, Infallible>>,
    start: Instant,
}
impl Events {
    async fn emit(&self, kind: &str, mut value: Value) -> Result<(), String> {
        value["event"] = json!(kind);
        value["ms"] = json!(self.start.elapsed().as_millis());
        self.tx
            .send(Ok(Bytes::from(value.to_string() + "\n")))
            .await
            .map_err(|_| "Viewer disconnected".into())
    }
}
fn valid_host(h: &HeaderMap, rt: &Runtime) -> bool {
    h.get("host").and_then(|s| s.to_str().ok()) == Some(&rt.host)
}
async fn page(State(rt): State<Runtime>, h: HeaderMap) -> Response {
    if !valid_host(&h, &rt) {
        return StatusCode::FORBIDDEN.into_response();
    }
    match std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"),"/../index.html")){
        Ok(html)=>([("cache-control","no-store"),("x-frame-options","DENY"),("referrer-policy","no-referrer"),("content-security-policy","default-src 'self'; img-src 'self' blob: data:; font-src data:; connect-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; worker-src blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")],Html(html)).into_response(),
        Err(_)=>(StatusCode::NOT_FOUND,"Build index.html using node build.mjs").into_response(),
    }
}
async fn models(rt: &Runtime) -> Result<Vec<String>, String> {
    let data: Value = rt
        .http
        .get(format!("{}/api/tags", rt.url))
        .timeout(Duration::from_secs(4))
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;
    Ok(data["models"]
        .as_array()
        .ok_or("No models found")?
        .iter()
        .filter_map(|item| item["name"].as_str())
        .filter(|name| [VISION, GRANITE, tools::EMBED].contains(name))
        .map(str::to_owned)
        .collect())
}
async fn status(State(rt): State<Runtime>, headers: HeaderMap) -> Response {
    if !valid_host(&headers, &rt) {
        return StatusCode::FORBIDDEN.into_response();
    }
    match models(&rt).await{
        Ok(list)=>Json(json!({"models":list,"model":GRANITE,"vision":VISION,"embedding":tools::EMBED,"protocol":1,"graniteTrace":granite::available(),"ablation":true})).into_response(),
        Err(_)=>(StatusCode::SERVICE_UNAVAILABLE,"Ollama unavailable").into_response()
    }
}
async fn run(State(rt): State<Runtime>, headers: HeaderMap, Json(req): Json<Request>) -> Response {
    let origin = format!("http://{}", rt.host);
    if !valid_host(&headers, &rt)
        || headers.get("origin").and_then(|s| s.to_str().ok()) != Some(&origin)
        || headers.get("x-tokenscope").and_then(|s| s.to_str().ok()) != Some("1")
    {
        return (StatusCode::FORBIDDEN, "Use the local TokenScope page.").into_response();
    }
    if req.prompt.trim().is_empty()
        || req.prompt.chars().count() > 2400
        || !(1..=7).contains(&req.budget)
        || !(0..=1000).contains(&req.stock)
        || Session::new(&req.topic, req.stock).instruction().is_none()
    {
        return (
            StatusCode::BAD_REQUEST,
            "Invalid topic, prompt, stock or tool budget",
        )
            .into_response();
    }
    if !req.edits.is_empty()
        && (!req.capture
            || req.topic == "vision"
            || req.edits.len() > 12288
            || !req.edits.iter().all(granite::Edit::valid))
    {
        return (StatusCode::BAD_REQUEST, "Invalid Granite intervention").into_response();
    }
    if req.topic == "vision" {
        if !req.image.as_ref().is_some_and(|s| {
            s.len() < 1_800_000 && (s.starts_with("/9j/") || s.starts_with("iVBORw0KGgo"))
        }) {
            return (
                StatusCode::BAD_REQUEST,
                "Choose a PNG or JPEG for the vision model",
            )
                .into_response();
        }
    } else if req.image.is_some() {
        return StatusCode::BAD_REQUEST.into_response();
    }
    let Ok(permit) = rt.gate.clone().try_acquire_owned() else {
        return (
            StatusCode::TOO_MANY_REQUESTS,
            "A local run is active. Stop it before starting another.",
        )
            .into_response();
    };
    let (tx, rx) = mpsc::channel(128);
    tokio::spawn(async move {
        let _permit = permit;
        let events = Events {
            tx,
            start: Instant::now(),
        };
        let result = tokio::select! {
            _=events.tx.closed()=>return,
            res=tokio::time::timeout(Duration::from_secs(210),generate(&rt,&req,&events))=>res.unwrap_or_else(|_|Err("Run exceeded 210 seconds".into())),
        };
        if let Err(message) = result {
            let _ = events.emit("error", json!({"message":message})).await;
        }
    });
    Response::builder()
        .header("content-type", "application/x-ndjson; charset=utf-8")
        .header("cache-control", "no-store")
        .header("x-content-type-options", "nosniff")
        .body(Body::from_stream(ReceiverStream::new(rx)))
        .unwrap()
}
struct Turn {
    content: String,
    calls: Vec<Value>,
    count: u64,
    reason: String,
}
async fn inference(
    rt: &Runtime,
    request: &Value,
    events: &Events,
    turn: usize,
) -> Result<Turn, String> {
    let mut response = rt
        .http
        .post(format!("{}/api/chat", rt.url))
        .json(request)
        .send()
        .await
        .map_err(|e| format!("Local inference failed: {e}"))?;
    if !response.status().is_success() {
        let msg = response.text().await.unwrap_or_default();
        return Err(format!(
            "Ollama: {}",
            msg.chars().take(400).collect::<String>()
        ));
    }
    let mut output = Turn {
        content: String::new(),
        calls: vec![],
        count: 0,
        reason: String::new(),
    };
    let mut buffer = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
        buffer.extend_from_slice(&chunk);
        if buffer.len() > 1_000_000 {
            return Err("Unexpected inference stream".into());
        }
        while let Some(pos) = buffer.iter().position(|&b| b == b'\n') {
            let line: Vec<_> = buffer.drain(..=pos).collect();
            if line.iter().all(u8::is_ascii_whitespace) {
                continue;
            }
            let obj: Value = serde_json::from_slice(&line)
                .map_err(|e| format!("Decoding Ollama stream: {e}"))?;
            if let Some(msg) = obj["error"].as_str() {
                return Err(msg.to_string());
            }
            let m = &obj["message"];
            let text = m["content"].as_str().unwrap_or("");
            output.content.push_str(text);
            // Whitelist public completions only. Never forward a thinking field.
            if m["thinking"].as_str().unwrap_or("").is_empty()
                && (!text.is_empty() || obj["logprobs"].as_array().is_some_and(|a| !a.is_empty()))
            {
                let mut candidates = vec![];
                if let Some(rows) = obj["logprobs"].as_array() {
                    for row in rows {
                        let top = row["top_logprobs"]
                            .as_array()
                            .into_iter()
                            .flatten()
                            .take(4)
                            .map(|v| json!([v["token"], v["logprob"]]))
                            .collect::<Vec<_>>();
                        candidates
                            .push(json!({"piece":row["token"],"lp":row["logprob"],"top":top}));
                    }
                }
                events
                    .emit(
                        "delta",
                        json!({"turn":turn,"text":text,"tokens":candidates}),
                    )
                    .await?;
            }
            if let Some(calls) = m["tool_calls"].as_array() {
                for c in calls {
                    events.emit("proposal",json!({"turn":turn,"name":c["function"]["name"],"args":c["function"]["arguments"],"id":c["id"]})).await?;
                    output.calls.push(c.clone());
                }
            }
            if obj["done"] == true {
                output.count = obj["eval_count"].as_u64().unwrap_or(0);
                output.reason = obj["done_reason"].as_str().unwrap_or("stop").to_string();
                events.emit("usage",json!({"turn":turn,"input":obj["prompt_eval_count"],"count":output.count,"eval_ns":obj["eval_duration"],"reason":output.reason})).await?;
                return Ok(output);
            }
        }
    }
    Err("Inference ended before Ollama reported completion".into())
}
async fn generate(rt: &Runtime, req: &Request, events: &Events) -> Result<(), String> {
    let mut session = Session::new(&req.topic, req.stock);
    let model = if req.topic == "vision" {
        VISION
    } else {
        GRANITE
    };
    let list = models(rt).await?;
    if !list.iter().any(|s| s == model) {
        return Err(format!("Missing local model {model}"));
    }
    let mut user = json!({"role":"user","content":req.prompt});
    if let Some(image) = &req.image {
        user["images"] = json!([image])
    }
    let mut decoder = if req.capture && model == GRANITE {
        Some(match rt.warm.lock().unwrap().take() {
            Some(decoder) => decoder,
            None => granite::Decoder::start(rt.frames.clone())?,
        })
    } else {
        None
    };
    let mut messages = vec![
        json!({"role":"system","content":session.instruction().unwrap()}),
        user,
    ];
    let tools = session.tools();
    events.emit("start",json!({"model":model,"engine":if decoder.is_some(){"llama.cpp · Metal"}else{"Ollama"},"topic":req.topic,"tools":tools,"prompt":req.prompt,"instruction":session.instruction(),"edits":req.edits,"budget":req.budget,"inventory":session.inventory()})).await?;
    let mut calls = 0;
    let mut count = 0;
    let mut review = false;
    for turn in 1..=req.budget + 2 {
        let reasoning = req.topic == "reasoning";
        let allowed = calls < req.budget && !tools.is_empty() && (!reasoning || review);
        let purpose = match (req.topic.as_str(), turn, review) {
            ("reasoning", 1, _) => "Proposal",
            ("reasoning", _, true) if calls == 0 => "Check",
            ("coding", 1, _) => "Code",
            ("agents", _, _) => "Decision",
            (_, 1, _) => "Request",
            _ => "Response",
        };
        let mut request = json!({"model":model,"messages":messages,"stream":true,"logprobs":true,"top_logprobs":4,"keep_alive":"5m","options":{"num_ctx":8192,"num_predict":if req.topic=="coding"{768}else{384},"temperature":0,"seed":17}});
        if allowed {
            request["tools"] = json!(tools)
        }
        events
            .emit(
                "turn",
                json!({"turn":turn,"model":model,"available":allowed,"purpose":purpose}),
            )
            .await?;
        let result = if let Some(d) = decoder.as_mut() {
            d.infer(&request, events, turn, &req.edits).await?
        } else {
            inference(rt, &request, events, turn).await?
        };
        count += result.count;
        if reasoning && !review && result.calls.is_empty() && result.reason != "length" {
            review = true;
            let check="Solve the original request independently. Call calculate for the final numerical expression if applicable. Use the exact tool result in the final answer. Give one brief explanation, no extra calculations.";
            // A fresh context prevents the draft from anchoring the check.
            messages[0]["content"] = json!(check);
            events
                .emit("review", json!({"turn":turn,"instruction":check}))
                .await?;
            continue;
        }
        if result.calls.is_empty() || result.reason == "length" {
            if result.content.trim().is_empty() && result.reason != "length" {
                return Err("The model returned no visible output.".into());
            }
            // A cancelled or failed worker is dropped, never reused partway through a stream.
            if decoder.is_some() {
                *rt.warm.lock().unwrap() = decoder.take();
            }
            return events
                .emit(
                    "done",
                    json!({"turn":turn,"count":count,"calls":calls,"reason":result.reason,"inventory":session.inventory()}),
                )
                .await;
        }
        messages
            .push(json!({"role":"assistant","content":result.content,"tool_calls":result.calls}));
        for c in &result.calls {
            let name = c["function"]["name"].as_str().unwrap_or("");
            let args = &c["function"]["arguments"];
            if calls >= req.budget {
                events
                    .emit(
                        "rejected",
                        json!({"turn":turn,"name":name,"result":{"error":"Call budget exhausted"}}),
                    )
                    .await?;
                return events
                    .emit(
                        "done",
                        json!({"turn":turn,"count":count,"calls":calls,"reason":"budget","inventory":session.inventory()}),
                    )
                    .await;
            }
            calls += 1;
            events
                .emit(
                    "dispatch",
                    json!({"turn":turn,"name":name,"args":args,"ordinal":calls}),
                )
                .await?;
            let t = Instant::now();
            let (kind, observation) = match session.call(rt, name, args).await {
                Ok(value) => ("result", value),
                Err(error) => ("rejected", json!({"error":error})),
            };
            events.emit(kind,json!({"turn":turn,"name":name,"result":observation,"ordinal":calls,"elapsed_us":t.elapsed().as_micros()})).await?;
            messages.push(json!({"role":"tool","tool_name":name,"tool_call_id":c["id"],"content":observation.to_string()}));
        }
        if calls >= req.budget {
            messages.push(json!({"role":"user","content":"The call limit has been reached. No further actions are allowed. Summarize only the confirmed results and identify anything not verified."}));
        }
    }
    Err("Turn limit reached".into())
}
async fn launch(rt: &Runtime) -> Result<Option<Child>, Box<dyn std::error::Error>> {
    if models(rt).await.is_ok() {
        return Ok(None);
    }
    let mut process = Command::new("ollama");
    process
        .arg("serve")
        .env("OLLAMA_HOST", &rt.url)
        .env("OLLAMA_NO_CLOUD", "1")
        .env("OLLAMA_NOPRUNE", "1")
        .env("OLLAMA_NUM_PARALLEL", "1")
        .env("OLLAMA_DEBUG", "false")
        .env("OLLAMA_DEBUG_LOG_REQUESTS", "false")
        .env("OLLAMA_NOHISTORY", "1")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    let mut child = process.spawn()?;
    for _ in 0..80 {
        tokio::time::sleep(Duration::from_millis(125)).await;
        if models(rt).await.is_ok() {
            return Ok(Some(child));
        }
        if child.try_wait()?.is_some() {
            break;
        }
    }
    Err("Ollama could not start on the private loopback port".into())
}
#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let host = "127.0.0.1:4371".to_string();
    let listener = TcpListener::bind(&host).await?;
    let rt = Runtime {
        url: "http://127.0.0.1:11673".into(),
        host: host.clone(),
        http: Client::builder()
            .no_proxy()
            .redirect(Policy::none())
            .timeout(Duration::from_secs(120))
            .build()?,
        gate: Arc::new(Semaphore::new(1)),
        frames: granite::Cache::default(),
        warm: Default::default(),
    };
    let mut child = launch(&rt).await?;
    println!("TokenScope running at http://{host}/#systems/reasoning\nLocal models: {:?}\nPress Control-C to stop.",models(&rt).await?);
    let app = Router::new()
        .route("/", get(page))
        .route("/api/status", get(status))
        .route("/api/run", post(run))
        .route("/api/frame/{id}/{layer}", get(granite::read_layer))
        .layer(DefaultBodyLimit::max(2_000_000))
        .with_state(rt);
    tokio::select! {
        result=axum::serve(listener,app).into_future()=>result?,
        _=tokio::signal::ctrl_c()=>{}
    }
    if let Some(c) = child.as_mut() {
        let _ = c.kill().await;
    }
    Ok(())
}
