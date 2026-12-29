// The mission got a new phase. Rust says where we forgot it.
enum Phase {
    Countdown { seconds: u32 },
    Cruise { days: u32 },
    Landing { metres: u32 },
    Docked { port: String }, // the new one
}
use Phase::*;

fn report(phase: Phase) -> String {
    match phase {
        Countdown { seconds } => format!("T minus {seconds}"),
        Cruise { days } => format!("{days} days to go"),
        Landing { metres } if metres < 100 => "Nearly there".into(),
        Landing { metres } => format!("{metres} m above the ground"),
    }
}

fn main() {
    let mission = [
        Countdown { seconds: 3 },
        Cruise { days: 203 },
        Landing { metres: 40 },
        Docked { port: "north".into() },
    ];
    for phase in mission {
        println!("{}", report(phase));
    }
}
