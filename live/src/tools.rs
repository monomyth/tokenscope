use crate::{expression, Runtime};
use serde_json::{json, Value};
pub const GRANITE: &str = "granite4.1:3b";
pub const VISION: &str = "benzie/llava-phi-3:latest";
pub const EMBED: &str = "nomic-embed-text:latest";

pub struct Session {
    pub topic: String,
    stock: i64,
    packed: i64,
    inspected: bool,
}

fn schema(name: &str, desc: &str, fields: &[(&str, &str, &str)]) -> Value {
    let mut props = json!({});
    for (k, t, d) in fields {
        props[k] = json!({"type":t,"description":d})
    }
    json!({"type":"function","function":{"name":name,"description":desc,"parameters":{"type":"object","properties":props,"required":fields.iter().map(|a|a.0).collect::<Vec<_>>(),"additionalProperties":false}}})
}

fn integer(args: &Value, key: &str, lo: i64, hi: i64) -> Result<i64, String> {
    args[key]
        .as_i64()
        .filter(|v| (lo..=hi).contains(v))
        .ok_or_else(|| format!("{key} must be an integer between {lo} and {hi}"))
}
fn number(args: &Value, key: &str) -> Result<f64, String> {
    args[key]
        .as_f64()
        .filter(|n| n.is_finite() && n.abs() <= 1e6)
        .ok_or_else(|| format!("Invalid {key}"))
}
fn string<'a>(args: &'a Value, key: &str) -> Result<&'a str, String> {
    args[key]
        .as_str()
        .filter(|s| !s.trim().is_empty() && s.len() <= 600)
        .ok_or_else(|| format!("Invalid {key}"))
}
impl Session {
    pub fn new(topic: &str, stock: i64) -> Self {
        Self {
            topic: topic.to_owned(),
            stock,
            packed: 0,
            inspected: false,
        }
    }
    pub fn inventory(&self) -> Option<Value> {
        (self.topic == "agents")
            .then(|| json!({"shelf":self.stock,"parcel":self.packed,"inspected":self.inspected}))
    }
    pub fn instruction(&self) -> Option<&'static str> {
        Some(match self.topic.as_str(){
            "reasoning"=>"Provide a short proposed answer and one independently checkable equation or reason. If a calculator is available and arithmetic is needed, call it for the final numeric expression. Do not write a scratchpad. Use at most 70 words.",
            "agents"=>"You are an inventory agent. Use the inventory tools to actually fulfill the user's order, one action per turn. Always read stock first. Order only the shortfall if needed. Pack the requested quantity once, then inspect the parcel to verify it. Use the tool results rather than guessing. Finish immediately after verification with one concise sentence. The inventory exists only for this session.",
            "coding"=>"Write the requested code. For the kit price task only, call test_price with a single numeric expression using n, the number of kits, before giving your final function. Use the test feedback to fix failures. Finish with a concise code block and factual test status. For other tasks give clean, complete code and do not claim it was executed.",
            "tools"=>"Use a matching tool to answer the request. The quote tool takes an integer price in cents. The calculator takes arithmetic expressions. Report the returned result concisely, in the requested units. Do not fabricate tool results.",
            "retrieval"=>"Call search_notes with a short search phrase for the question. Answer using only the matching notes and cite their IDs. If the answer is missing, say so.",
            "robotics"=>"Call check_reach for the requested gripper coordinates in meters, with the arm shoulder at (0,0,0). Use the returned joint data. State whether the mathematical target is reachable and explain the distance constraint. This is a kinematic analysis only. Never claim any physical action. Keep your answer under 65 words, plain text, no LaTeX.",
            "training"=>"Use train_line to fit y = w*x using the requested learning rate and number of updates. Use 0.06 and 8 updates if omitted. Explain from the returned measurements whether loss decreased. Do not guess the results.",
            "vision"=>"Describe the image in the context of the question. Be concise.",
            _=>return None,
        })
    }
    pub fn tools(&self) -> Vec<Value> {
        let quantity = ("quantity", "integer", "Number of kits, from 1 to 1000");
        match self.topic.as_str(){
            "agents"=>vec![
                schema("stock","Read the current number of available kits.",&[]),
                schema("restock","Add the exact shortfall to available stock.",&[quantity]),
                schema("pack","Transfer the requested number of kits from shelf into the parcel.",&[quantity]),
                schema("inspect_parcel","Check the number of packed kits to verify the order.",&[])],
            "coding"=>vec![schema("test_price","Execute the proposed price in cents per order against 5 test cases. Kits cost 100 cents each, or 90 cents each for the entire order at n >= 10. Supply just the expression. No return keyword or function wrapper.",&[("expression","string","Numeric expression for the total. Use only n, numbers, parentheses, + - * /, comparisons and JavaScript ternary ?:")])],
            "reasoning"=>vec![schema("calculate","Compute the numeric answer for an arithmetic expression.",&[("expression","string","Use numbers, parentheses and + - * / % only")])],
            "tools"=>vec![schema("quote","Multiply quantity by unit price and return the total in cents.",&[quantity,("unit_cents","integer","Price of one item in cents, 0 to 1000000")]),
                schema("calculate","Evaluate a numeric arithmetic expression.",&[("expression","string","Only numbers, parentheses and + - * / %")])],
            "retrieval"=>vec![schema("search_notes","Semantic search of the local store policy notes.",&[("query","string","Short question or search phrase")])],
            "robotics"=>vec![schema("check_reach","Check two-link inverse kinematics for a target in meters.",&[("x","number","Target x in meters"),("y","number","Target y in meters"),("z","number","Target z in meters")])],
            "training"=>vec![schema("train_line","Fit a scalar to (1,2), (2,4), (3,6) by gradient descent from w=0.35.",&[("rate","number","Learning rate, from 0.001 to 0.3"),("updates","integer","Step count, from 1 to 32")])],
            _=>vec![],
        }
    }
    // No command dispatcher, filesystem, browser or external host is reachable.
    pub async fn call(&mut self, rt: &Runtime, name: &str, a: &Value) -> Result<Value, String> {
        let tool = self
            .tools()
            .into_iter()
            .find(|v| v["function"]["name"] == name)
            .ok_or("Tool unavailable for this topic")?;
        let keys = tool["function"]["parameters"]["properties"]
            .as_object()
            .unwrap();
        let args = a.as_object().ok_or("Expected argument object")?;
        if keys.len() != args.len() || !args.keys().all(|k| keys.contains_key(k)) {
            return Err("Incorrect argument names".into());
        }
        let qty = || integer(a, "quantity", 1, 1000);
        Ok(match name {
            "stock" => json!({"available":self.stock}),
            "restock" => {
                self.stock += qty()?;
                json!({"available":self.stock})
            }
            "pack" => {
                let n = qty()?;
                if n > self.stock {
                    return Err(format!(
                        "Only {} kits available. Restock the difference.",
                        self.stock
                    ));
                }
                if self.packed != 0 {
                    return Err("Parcel already packed. Inspect the parcel.".into());
                }
                self.inspected = false;
                self.stock -= n;
                self.packed += n;
                json!({"packed":n,"remaining":self.stock})
            }
            "inspect_parcel" => {
                self.inspected = true;
                json!({"in_parcel":self.packed,"remaining":self.stock})
            }
            "quote" => json!({"total_cents":qty()?*integer(a,"unit_cents",0,1_000_000)?}),
            "calculate" => {
                let text = string(a, "expression")?;
                if text.contains('n') {
                    return Err("Numbers only".into());
                }
                json!({"value":expression::evaluate(text,0.)?})
            }
            "test_price" => {
                let text = string(a, "expression")?;
                let mut rows = vec![];
                let mut passed = 0;
                for n in [1, 9, 10, 11, 25] {
                    let got = expression::evaluate(text, n as f64)?;
                    let expected = n * if n >= 10 { 90 } else { 100 };
                    if (got - expected as f64).abs() < 1e-8 {
                        passed += 1
                    }
                    rows.push(json!({"n":n,"actual":got,"expected":expected}));
                }
                json!({"passed":passed,"tests":rows,"total":5})
            }
            "check_reach" => {
                let (x, y, z) = (number(a, "x")?, number(a, "y")?, number(a, "z")?);
                let (l1, l2) = (1.3_f64, 1.2_f64);
                let r = x.hypot(z);
                let d = r.hypot(y);
                let mut answer = json!({"distance_m":d,"min_m":0.1,"max_m":2.5,"link_lengths_m":[l1,l2],"reachable":false});
                if (0.1..=2.5).contains(&d) {
                    let elbow = ((d * d - l1 * l1 - l2 * l2) / (2. * l1 * l2))
                        .clamp(-1., 1.)
                        .acos();
                    let shoulder = y.atan2(r) - (l2 * elbow.sin()).atan2(l1 + l2 * elbow.cos());
                    answer["reachable"] = json!(true);
                    answer["angles_deg"] = json!({"yaw":x.atan2(z).to_degrees(),"shoulder":shoulder.to_degrees(),"elbow":elbow.to_degrees()});
                }
                answer
            }
            "train_line" => {
                let rate = number(a, "rate")?;
                let n = integer(a, "updates", 1, 32)?;
                if !(0.001..=0.3).contains(&rate) {
                    return Err("Rate must be between 0.001 and 0.3".into());
                }
                let mut w = 0.35_f64;
                let mut losses = vec![];
                for j in 0..=n {
                    let mut loss = 0.;
                    let mut grad = 0.;
                    for x in [1., 2., 3.] {
                        let err = w * x - 2. * x;
                        loss += err * err / 3.;
                        grad += 2. * err * x / 3.;
                    }
                    losses.push(loss);
                    if j < n {
                        w -= rate * grad;
                    }
                }
                json!({"weight":w,"initial_loss":losses[0],"final_loss":losses.last(),"losses":losses})
            }
            "search_notes" => search(rt, string(a, "query")?).await?,
            _ => return Err("Unknown tool".into()),
        })
    }
}
async fn search(rt: &Runtime, query: &str) -> Result<Value, String> {
    let docs = [
        "Returns are accepted within 30 days with the receipt.",
        "Orders ship in two business days.",
        "A receipt is emailed after payment.",
        "Store credit expires one year after purchase.",
    ];
    let mut texts = vec![format!("search_query: {query}")];
    texts.extend(docs.iter().map(|s| format!("search_document: {s}")));
    let response = rt
        .http
        .post(format!("{}/api/embed", rt.url))
        .json(&json!({"model":EMBED,"input":texts,"keep_alive":"3m"}))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let body: Value = response.json().await.map_err(|e| e.to_string())?;
    let enc = body["embeddings"]
        .as_array()
        .filter(|rows| rows.len() == 5)
        .ok_or("Local Nomic embeddings unavailable")?;
    let vector = |v: &Value| {
        v.as_array()
            .unwrap()
            .iter()
            .map(|n| n.as_f64().unwrap_or(0.))
            .collect::<Vec<_>>()
    };
    let q = vector(&enc[0]);
    let norm = |v: &[f64]| v.iter().map(|x| x * x).sum::<f64>().sqrt();
    let mut hits = docs
        .iter()
        .enumerate()
        .map(|(i, t)| {
            let v = vector(&enc[i + 1]);
            let sim =
                q.iter().zip(&v).map(|(a, b)| a * b).sum::<f64>() / (norm(&q) * norm(&v)).max(1e-8);
            (sim, json!({"id":format!("D{}",i+1),"text":t,"cosine":sim}))
        })
        .collect::<Vec<_>>();
    hits.sort_by(|a, b| b.0.total_cmp(&a.0));
    Ok(json!({"model":EMBED,"dimensions":q.len(),"matches":[hits[0].1,hits[1].1]}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use tokio::sync::Semaphore;
    fn local() -> Runtime {
        Runtime {
            http: reqwest::Client::new(),
            url: String::new(),
            host: String::new(),
            gate: Arc::new(Semaphore::new(1)),
            frames: Default::default(),
            warm: Default::default(),
        }
    }
    #[tokio::test]
    async fn no_cross_topic_calls_or_invalid_mutations() {
        let rt = local();
        let mut agent = Session::new("agents", 2);
        for (k, args) in [
            ("run", json!({})),
            ("quote", json!({"quantity":1,"unit_cents":20})),
            ("pack", json!({"quantity":3})),
            ("restock", json!({"quantity":"3"})),
            ("restock", json!({"quantity":4,"other":1})),
        ] {
            assert!(agent.call(&rt, k, &args).await.is_err());
        }
        assert_eq!(
            agent.inventory().unwrap(),
            json!({"shelf":2,"parcel":0,"inspected":false})
        );
        agent.call(&rt, "inspect_parcel", &json!({})).await.unwrap();
        agent
            .call(&rt, "pack", &json!({"quantity":2}))
            .await
            .unwrap();
        assert!(!agent.inspected);
        agent.call(&rt, "inspect_parcel", &json!({})).await.unwrap();
        assert_eq!(
            agent.inventory().unwrap(),
            json!({"shelf":0,"parcel":2,"inspected":true})
        );
    }
    #[tokio::test]
    async fn price_uses_generated_expression() {
        let rt = local();
        let mut code = Session::new("coding", 0);
        for (expr, count) in [("n>10?90*n:100*n", 4), ("n>=10?90*n:100*n", 5), ("0", 0)] {
            let data = code
                .call(&rt, "test_price", &json!({"expression":expr}))
                .await
                .unwrap();
            assert_eq!(data["passed"], count);
        }
    }
}
