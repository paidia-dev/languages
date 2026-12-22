//! The e-graph as a graph (the framework's docs/protocol.md §5.3): a node for each e-class, named
//! by its sort and the globals in it, with an edge to each of its e-nodes; and from an e-node an
//! edge to the e-class of each argument, numbered where it has more than one. A number, a string
//! or another value without an e-class is part of its e-node's label.

use std::collections::BTreeSet;

use egglog::{EGraph, SerializeConfig};
use egraph_serialize::{EGraph as Drawn, NodeId};
use serde_json::{Value as Json, json};

/// The most tables that are drawn, as many as the project's web demo draws.
const TABLES: usize = 40;

/// How many rows of each table are drawn: the first of these with which the graph has no more
/// than `NODES` nodes, which a page lays out at once.
const ROWS: [usize; 5] = [40, 20, 10, 5, 2];
const NODES: usize = 200;

/// `{ graph, omitted }`: `graph` is null without an e-class; `omitted` names the tables that are
/// not drawn whole.
pub fn graph(egraph: &mut EGraph) -> Json {
    let serialized = |rows| {
        egraph.serialize(SerializeConfig {
            max_functions: Some(TABLES),
            max_calls_per_function: Some(rows),
            ..SerializeConfig::default()
        })
    };
    let mut output = serialized(ROWS[0]);
    for rows in &ROWS[1..] {
        if output.egraph.nodes.keys().filter(|id| !is_value(id)).count() <= NODES {
            break;
        }
        output = serialized(*rows);
    }
    let drawn = &output.egraph;
    let types = egraph.type_info();
    let unionable = |sort: &str| {
        (types.get_sort_by_name(sort)).is_some_and(|s| s.is_eq_sort() && types.is_sort_unionable(s))
    };

    let mut classes = BTreeSet::new();
    let (mut nodes, mut edges) = (Vec::new(), Vec::new());
    for (id, node) in drawn.nodes.iter().filter(|(id, _)| !is_value(id)) {
        let data = drawn.class_data.get(&node.eclass);
        let sort = data.and_then(|d| d.typ.as_deref()).unwrap_or_default();
        let class = unionable(sort);

        let mut label = node.op.clone();
        let mut arguments = Vec::new();
        for (index, child) in node.children.iter().enumerate() {
            if is_value(child) {
                label.push_str(&format!(" {}", value(drawn, child)));
                inside(drawn, child, &mut arguments, index + 1);
            } else {
                arguments.push((index + 1, drawn[child].eclass.clone()));
            }
        }
        // A row of a relation, or of a function to a value, about no term: not of the e-graph.
        if !class && arguments.is_empty() {
            continue;
        }
        if class {
            edges.push(json!({ "from": node.eclass.as_ref(), "to": id.as_ref() }));
            classes.insert(node.eclass.clone());
        } else if let Some(result) = drawn.nodes.get(&primitive(node.eclass.as_ref())) {
            // A function's value; a relation has none to show.
            label.push_str(&format!(" = {}", result.op));
        }
        let several = arguments.len() > 1;
        for (index, class) in arguments {
            let mut edge = json!({ "from": id.as_ref(), "to": class.as_ref() });
            if several {
                edge["label"] = json!(index.to_string());
            }
            edges.push(edge);
            classes.insert(class);
        }
        let kind = if class { "e-node" } else { "fact" };
        nodes.push(json!({ "id": id.as_ref(), "label": label, "kind": kind }));
    }
    let shown = classes.iter().map(|id| {
        let data = drawn.class_data.get(id);
        let sort = data.and_then(|d| d.typ.clone()).unwrap_or_default();
        let label = match data.and_then(|d| d.extra.get("let")) {
            Some(globals) => format!("{sort} {globals}"),
            None => sort,
        };
        json!({ "id": id.as_ref(), "label": label, "kind": "e-class" })
    });
    let mut all: Vec<Json> = shown.collect();
    if all.is_empty() {
        return json!({ "graph": null, "omitted": [] });
    }
    all.append(&mut nodes);
    let omitted = [output.truncated_functions, output.discarded_functions].concat();
    json!({
        "graph": { "nodes": all, "edges": edges, "layout": "layered" },
        "omitted": omitted,
    })
}

/// The serialized graph gives a value a node of its own, which its id says (`to_node_id`).
fn is_value(id: &NodeId) -> bool {
    id.as_ref().starts_with("primitive-")
}

fn primitive(class: &str) -> NodeId {
    format!("primitive-{class}").into()
}

/// A value as text; a container with what it holds, a term in it as `·`.
fn value(drawn: &Drawn, id: &NodeId) -> String {
    let node = &drawn[id];
    if node.children.is_empty() {
        return node.op.clone();
    }
    let items = node.children.iter().map(|child| match is_value(child) {
        true => value(drawn, child),
        false => "·".to_string(),
    });
    format!("({} {})", node.op, items.collect::<Vec<_>>().join(" "))
}

/// The e-classes of the terms inside a container.
fn inside(
    drawn: &Drawn,
    id: &NodeId,
    found: &mut Vec<(usize, egraph_serialize::ClassId)>,
    index: usize,
) {
    for child in &drawn[id].children {
        match is_value(child) {
            true => inside(drawn, child, found, index),
            false => found.push((index, drawn[child].eclass.clone())),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::run::{last, run};

    fn drawn(text: &str) -> Json {
        run("", text, 0, |_, _| {});
        last(graph)
    }

    /// The labels of the nodes, and the edges as "from label -> to label", sorted.
    fn shown(drawn: &Json) -> (Vec<String>, Vec<String>) {
        let graph = &drawn["graph"];
        let list = |key: &str| graph[key].as_array().cloned().unwrap_or_default();
        let text = |json: &Json| json.as_str().unwrap_or_default().to_string();
        let label = |id: &Json| {
            let nodes = list("nodes");
            let node = nodes.iter().find(|n| n["id"] == *id).expect("a node of that id");
            text(&node["label"])
        };
        let mut nodes: Vec<_> = list("nodes").iter().map(|n| text(&n["label"])).collect();
        let mut edges: Vec<_> = (list("edges").iter())
            .map(|e| {
                format!("{} -{}> {}", label(&e["from"]), text(&e["label"]), label(&e["to"]))
            })
            .collect();
        nodes.sort();
        edges.sort();
        (nodes, edges)
    }

    #[test]
    fn equal_terms_share_a_class_and_values_are_part_of_their_node() {
        let (nodes, edges) = shown(&drawn(
            "(datatype Math (Num i64) (Add Math Math))
             (relation seen (Math))
             (function low (Math) i64 :no-merge)
             (let $a (Add (Num 1) (Num 2)))
             (union $a (Num 3))
             (seen $a)
             (set (low $a) 3)",
        ));
        assert_eq!(
            nodes,
            ["Add", "Math", "Math", "Math $a", "Num 1", "Num 2", "Num 3", "low = 3", "seen"],
        );
        assert_eq!(
            edges,
            [
                "Add -1> Math",
                "Add -2> Math",
                "Math $a -> Add",
                "Math $a -> Num 3",
                "Math -> Num 1",
                "Math -> Num 2",
                "low = 3 -> Math $a",
                "seen -> Math $a",
            ],
        );
    }

    #[test]
    fn terms_in_a_container_are_arguments() {
        let (nodes, edges) = shown(&drawn(
            "(datatype* (Term (Num i64) (All Terms)) (sort Terms (Vec Term)))
             (All (vec-of (Num 1)))",
        ));
        assert_eq!(nodes, ["All (vec-of ·)", "Num 1", "Term", "Term"]);
        assert_eq!(edges, ["All (vec-of ·) -> Term", "Term -> All (vec-of ·)", "Term -> Num 1"]);
    }

    #[test]
    fn a_program_of_relations_has_no_e_graph() {
        assert_eq!(drawn("(relation edge (i64 i64))(edge 1 2)")["graph"], Json::Null);
    }

    #[test]
    fn a_large_e_graph_is_drawn_in_part() {
        let drawn = drawn(
            "(datatype N (Z) (S N))
             (rule ((= x (S n))) ((S x)))
             (S (Z))
             (run 500)",
        );
        assert_eq!(drawn["omitted"], json!(["S"]));
        assert!(drawn["graph"]["nodes"].as_array().unwrap().len() <= NODES);
    }
}
