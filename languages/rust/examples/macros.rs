// Put the cursor on a macro call and open "Expand macro".

macro_rules! square {
    ($x:expr) => {
        $x * $x
    };
}

#[derive(Debug, Clone, PartialEq)]
struct Point {
    x: i32,
    y: i32,
}

fn main() {
    let p = Point { x: 3, y: square!(4) };
    println!("{:?}", p);
}
