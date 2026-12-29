// What a GPS receiver says, taken apart by one pattern.
// Nothing is copied: `time` is a piece of the sentence itself.

#[derive(Debug)]
struct Fix<'a> {
    time: &'a str,
    satellites: u32,
    altitude: f64,
}

fn read(sentence: &str) -> Option<Fix<'_>> {
    let parts: Vec<&str> = sentence.split(',').collect();
    let ["$GPGGA", time, .., satellites, _, altitude, "M", _, "M", _, _] = parts[..] else {
        return None; // another kind of sentence
    };
    Some(Fix {
        time,
        satellites: satellites.parse().ok()?,
        altitude: altitude.parse().ok()?,
    })
}

fn main() {
    let sentence = "$GPGGA,093015.00,4731.221,N,01041.905,E,1,09,0.9,1842.6,M,47.3,M,,*53";
    match read(sentence) {
        Some(Fix { time, satellites, altitude }) => {
            println!("{time}: {altitude} m high, by {satellites} satellites");
        }
        None => println!("No satellite is heard."),
    }
}
