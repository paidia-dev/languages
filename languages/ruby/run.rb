# frozen_string_literal: true

# Loaded before the program (`ruby -r`). Output goes out as it is written, uncaught exceptions get
# Ruby's own hints ("Did you mean?" and the underlined code), and the place of the one that ends
# the program is left in a file for the editor (./run.ts, ./messages.ts).
$stdout.sync = true

# The first handler set is the last to run.
at_exit do
  error = $!
  next if error.nil? || error.is_a?(SystemExit)
  # The frames of ./hidden.rb are the package's, not the program's.
  cause = error
  while cause
    frames = cause.backtrace_locations
    own = frames&.reject { _1.path.start_with?("/playground/") }
    cause.set_backtrace(own) if own && own.size < frames.size
    cause = cause.cause
  end
  place = error.backtrace_locations&.find { _1.path == "main.rb" } or next
  # The columns, if Ruby can tell: only for a line of ASCII, where a byte is a character.
  spot = ErrorHighlight.spot(error) if [NameError, TypeError, ArgumentError].any? { _1 === error }
  columns = spot.values_at(:first_column, :last_column) if spot && spot[:first_lineno] == place.lineno
  message = error.detailed_message(highlight: false, error_highlight: false)
  File.write("/playground/error", [place.lineno, *(columns || [-1, -1]), message].join("\n"))
end

require "error_highlight"
require "did_you_mean"
