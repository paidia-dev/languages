# SPDX-License-Identifier: MIT OR Apache-2.0

# What the editor knows of Elixir's library (languages/elixir/docs.ts), as one JSON file: for
# each documented module its first paragraph, and for each documented function and macro its
# arguments, its `@spec` and its documentation, from the modules' own documentation chunks.
#
#   elixir docs.exs OUT.json APPLICATION…
[out | applications] = System.argv()

# A link of ex_doc's to another entry is no address: its text stays.
markdown = &Regex.replace(~r/\[((?:[^\[\]]|\[[^\[\]]*\])*)\]\((?!http)[^)]*\)/u, &1, "\\1")
first = &(&1 |> String.trim() |> String.split("\n\n", parts: 2) |> hd() |> markdown.())

specs = fn module ->
  case Code.Typespec.fetch_specs(module) do
    {:ok, all} -> Map.new(all)
    :error -> %{}
  end
end

spec = fn name, clauses ->
  Enum.map_join(clauses, "\n", fn clause ->
    "@spec " <> Macro.to_string(Code.Typespec.spec_to_quoted(name, clause))
  end)
end

modules =
  for application <- applications,
      :ok = Application.ensure_loaded(String.to_atom(application)),
      module <- Application.spec(String.to_atom(application), :modules),
      {:docs_v1, _, _, _, %{"en" => about}, meta, entries} <- [Code.fetch_docs(module)],
      not is_map_key(meta, :deprecated),
      into: %{} do
    of = specs.(module)

    functions =
      for {{kind, name, arity}, _, signature, doc, meta} <- entries,
          kind in [:function, :macro],
          not is_map_key(meta, :deprecated),
          doc != :hidden,
          into: %{} do
        # A macro's own arity counts the caller's environment, and its name is marked.
        key = if kind == :macro, do: {:"MACRO-#{name}", arity + 1}, else: {name, arity}
        text = if is_map(doc), do: markdown.(doc["en"]), else: ""

        typed = if kind == :function, do: spec.(name, Map.get(of, key, [])), else: ""
        {"#{name}/#{arity}", [Enum.join(signature, " "), typed, text]}
      end

    {inspect(module), %{doc: first.(about), functions: functions}}
  end

File.write!(out, :json.encode(%{modules: modules}))
