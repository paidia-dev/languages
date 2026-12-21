# Runs a program after code the page's author put before it: both in one scope, each with its own
# line numbers. `DATA` is the program's text after `__END__`, as `ruby main.rb` gives it.
$0 = "main.rb"
->(source) do
  marker = source.match(/^__END__\r?\n/) or return
  data = File.open("main.rb")
  data.seek(marker.pre_match.bytesize + marker[0].bytesize)
  Object.const_set(:DATA, data)
end.call(File.read("main.rb"))
eval(File.read("/playground/hidden"), TOPLEVEL_BINDING, "hidden.rb", 1)
eval(File.read("main.rb"), TOPLEVEL_BINDING, "main.rb", 1)
