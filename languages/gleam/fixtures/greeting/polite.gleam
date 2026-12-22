//// A module of a site's own, for checks.gleam-libraries (docs/plan.md L62).

/// Greets someone by name.
pub fn hello(name: String) -> String {
  "Good day, " <> name <> "!"
}

/// How often this was called in the run: each starts anew.
@external(javascript, "./count.mjs", "next")
pub fn count() -> Int
