# Runs a program after code the page's author put before it: both in one scope, each with its own
# line numbers. `DATA` is the program's text after `__END__`, as `ruby main.rb` gives it.
$0 = "main.rb"
->(source) do
  marker = source.match(/^__END__\r?\n/) or return
  data = File.open("main.rb")
  data.seek(marker.pre_match.bytesize + marker[0].bytesize)
  Object.const_set(:DATA, data)
end.call(File.read("main.rb"))

# The frames under the program are this file's: no trace and no `caller` shows them.
Exception.prepend(Module.new do
  def backtrace = super&.grep_v(%r{\A/playground/hidden})
  def backtrace_locations = super&.reject { _1.path&.start_with?("/playground/hidden") }
end)
Kernel.prepend(Module.new do
  %i[caller caller_locations].each do |name|
    define_method(name) do |from = 1, count = nil|
      frames = super(1).reject { _1.to_s.start_with?("/playground/hidden") }
      count ? frames[from, count] : frames[from.is_a?(Range) ? from : from..]
    end
    private name
  end
end)
eval(File.read("/playground/hidden"), TOPLEVEL_BINDING, "hidden.rb", 1)
eval(File.read("main.rb"), TOPLEVEL_BINDING, "main.rb", 1)
