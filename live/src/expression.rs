// A deliberately small, non-Turing-complete expression language. No eval,
// identifiers other than n, property access, loops, subprocesses or I/O.
pub fn evaluate(input: &str, n: f64) -> Result<f64, String> {
    if !input.is_ascii() || input.is_empty() || input.len() > 220 {
        return Err("Use 1–220 ASCII characters".into());
    }
    let mut p = Parser { rest: input, n };
    let value = p.expr(0, 0)?;
    if !p.rest.trim().is_empty() {
        return Err(
            "Unexpected syntax. Only arithmetic, comparisons, n and ?: are supported.".into(),
        );
    }
    Ok(value)
}
struct Parser<'a> {
    rest: &'a str,
    n: f64,
}
impl Parser<'_> {
    fn take(&mut self, s: &str) -> bool {
        self.rest = self.rest.trim_start();
        if let Some(t) = self.rest.strip_prefix(s) {
            self.rest = t;
            true
        } else {
            false
        }
    }
    fn expr(&mut self, min: u8, depth: u8) -> Result<f64, String> {
        if depth > 30 {
            return Err("Expression too deep".into());
        }
        let mut a = if self.take("(") {
            let v = self.expr(0, depth + 1)?;
            if !self.take(")") {
                return Err("Missing )".into());
            }
            v
        } else if self.take("n") {
            self.n
        } else if self.take("-") {
            -self.expr(5, depth + 1)?
        } else {
            let len = self
                .rest
                .bytes()
                .take_while(|b| b.is_ascii_digit() || *b == b'.')
                .count();
            let v = self.rest[..len]
                .parse::<f64>()
                .map_err(|_| "Expected a number, n or (")?;
            self.rest = &self.rest[len..];
            v
        };
        loop {
            if min == 0 && self.take("?") {
                let yes = self.expr(0, depth + 1)?;
                if !self.take(":") {
                    return Err("Missing :".into());
                }
                let no = self.expr(0, depth + 1)?;
                a = if a != 0. { yes } else { no };
                break;
            }
            let ops = [
                ("===", 1),
                ("==", 1),
                ("!=", 1),
                ("<=", 2),
                (">=", 2),
                ("<", 2),
                (">", 2),
                ("+", 3),
                ("-", 3),
                ("*", 4),
                ("/", 4),
                ("%", 4),
            ];
            let Some((op, prec)) = ops.into_iter().find(|(k, p)| *p >= min && self.take(k)) else {
                break;
            };
            let b = self.expr(prec + 1, depth + 1)?;
            a = match op {
                "+" => a + b,
                "-" => a - b,
                "*" => a * b,
                "/" => a / b,
                "%" => a % b,
                "<" => u8::from(a < b) as f64,
                ">" => u8::from(a > b) as f64,
                "<=" => u8::from(a <= b) as f64,
                ">=" => u8::from(a >= b) as f64,
                "!=" => u8::from(a != b) as f64,
                _ => u8::from(a == b) as f64,
            };
        }
        if !a.is_finite() || a.abs() > 1e15 {
            return Err("Numeric result out of range".into());
        }
        Ok(a)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn allowed() {
        assert_eq!(evaluate("n >= 10 ? n * 90 : n * 100", 10.), Ok(900.));
        assert_eq!(evaluate("n * (n < 10 ? 100 : 90)", 9.), Ok(900.));
        assert_eq!(evaluate("2 + 3 * (8 - 4)", 0.), Ok(14.));
    }
    #[test]
    fn blocked() {
        for s in [
            "1/0",
            "n; foo()",
            "constructor",
            "1+2;",
            "a",
            "n +",
            "(1",
            "n ? 0",
            "n ** 5",
            "n = 2",
        ] {
            assert!(evaluate(s, 1.).is_err(), "{s}")
        }
    }
}
