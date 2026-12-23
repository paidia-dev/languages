# frozen_string_literal: true

# A proc: the place of an exception in the program, as ./messages.ts (`uncaught`) reads it, or nil. It is the
# line, the first and the last column or -1 twice, and the message. Its variables are its own, whatever those
# around its `eval` are called.
lambda do |error; place, spot, columns, message|
  place = error.backtrace_locations&.find { _1.path == "main.rb" } or next
  # The columns, if Ruby can tell: only for a line of ASCII, where a byte is a character.
  spot = ErrorHighlight.spot(error) if [NameError, TypeError, ArgumentError].any? { _1 === error }
  columns = spot.values_at(:first_column, :last_column) if spot && spot[:first_lineno] == place.lineno
  message = error.detailed_message(highlight: false, error_highlight: false)
  [place.lineno, *(columns || [-1, -1]), message].join("\n")
end
