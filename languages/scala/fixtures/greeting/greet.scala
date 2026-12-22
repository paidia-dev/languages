package greeting.polite

/** Greets `name` in the tone asked for. */
def greet(name: String, tone: Tone = Tone.Plain): String = tone match
  case Tone.Plain => s"Hello, $name!"
  case Tone.Warm => s"Dear $name, hello!"
