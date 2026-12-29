// Where nothing is near, no echo comes back, and there is no distance.
// Mend it: `.unwrap_or(4.0)`, as far as the sensor hears.

/// Metres to the wall, from the seconds until the echo.
fn distance(echo: Option<f64>) -> Option<f64> {
    let sound = 343.0; // metres per second
    echo.map(|seconds| seconds * sound / 2.0)
}

fn main() {
    let metres: f64 = distance(Some(0.0014));
    if metres < 0.3 {
        println!("Stop!");
    }
}
