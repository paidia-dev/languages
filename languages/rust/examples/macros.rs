// One table, and a macro writes the enum and its function from it.
// Put the cursor on `status!` below the macro and open "Expand macro".

macro_rules! status {
    ($($code:literal $name:ident $says:literal)*) => {
        #[derive(Debug, Clone, Copy)]
        enum Status { $($name = $code),* }

        impl Status {
            const ALL: &[Status] = &[$(Status::$name),*];

            fn says(self) -> &'static str {
                match self { $(Status::$name => $says),* }
            }
        }
    };
}

status! {
    200 Ok          "here it is"
    404 NotFound    "there is no such page"
    418 Teapot      "I make tea, not coffee"
    503 Unavailable "too many came at once"
}

fn main() {
    for &status in Status::ALL {
        println!("{} {status:?}: {}", status as u16, status.says());
    }
}
