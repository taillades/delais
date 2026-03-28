#!/usr/bin/env python3

"""Load a delay-spec YAML file and print its DAG representation."""

from __future__ import annotations

import argparse
from collections import defaultdict
import json
from pathlib import Path
import subprocess
from typing import Any

try:
    import yaml  # type: ignore
except ModuleNotFoundError:  # pragma: no cover - environment dependent
    yaml = None


def load_spec(path: Path) -> dict[str, Any]:
    if yaml is None:
        # Fall back to Ruby's stdlib YAML parser so the script stays usable
        # without requiring a local PyYAML installation.
        result = subprocess.run(
            [
                "ruby",
                "-e",
                'require "yaml"; require "json"; puts JSON.generate(YAML.load_file(ARGV[0]))',
                str(path),
            ],
            check=True,
            capture_output=True,
            text=True,
        )
        return json.loads(result.stdout)

    with path.open("r", encoding="utf-8") as handle:
        return yaml.safe_load(handle)


def iter_condition_facts(condition: dict[str, Any] | None) -> list[str]:
    if not condition:
        return []

    facts: list[str] = []
    for key in ("all", "any"):
        for entry in condition.get(key, []):
            fact = entry.get("fact")
            if fact:
                facts.append(fact)
    return facts


def add_edge(edges: dict[str, set[str]], src: str, dst: str) -> None:
    edges[src].add(dst)


def build_graph(spec: dict[str, Any]) -> tuple[dict[str, str], dict[str, set[str]]]:
    nodes: dict[str, str] = {}
    edges: dict[str, set[str]] = defaultdict(set)

    for fact in spec.get("facts", []):
        nodes[f"fact:{fact['id']}"] = f"fact {fact['id']}"

    for prompt in spec.get("prompts", []):
        pid = prompt["id"]
        pnode = f"prompt:{pid}"
        nodes[pnode] = f"prompt {pid}"
        add_edge(edges, pnode, f"fact:{pid}")

        for dependency in iter_condition_facts(prompt.get("show_if")):
            add_edge(edges, f"fact:{dependency}", pnode)

    for trigger in spec.get("trigger_types", []):
        tid = trigger["id"]
        tnode = f"trigger:{tid}"
        nodes[tnode] = f"trigger {tid}"
        add_edge(edges, "fact:trigger_type", tnode)

    for legal_case in spec.get("legal_cases", []):
        cid = legal_case["id"]
        cnode = f"case:{cid}"
        nodes[cnode] = f"case {cid}"

        for trigger_id in legal_case.get("trigger_types", []):
            add_edge(edges, f"trigger:{trigger_id}", cnode)

        for prompt_id in legal_case.get("classification_prompt_ids", []):
            add_edge(edges, f"fact:{prompt_id}", cnode)

        for dependency in iter_condition_facts(legal_case.get("case_filter")):
            add_edge(edges, f"fact:{dependency}", cnode)

    for deadline in spec.get("candidate_deadlines", []):
        did = deadline["id"]
        dnode = f"deadline:{did}"
        nodes[dnode] = f"deadline {did}"

        for case_id in deadline.get("legal_case_ids", []):
            add_edge(edges, f"case:{case_id}", dnode)

        for prompt_id in deadline.get("edge_case_prompt_ids", []):
            add_edge(edges, f"fact:{prompt_id}", dnode)

        base_date_fact = deadline.get("base_date_fact")
        if base_date_fact:
            add_edge(edges, f"fact:{base_date_fact}", dnode)

        calendar_id = deadline.get("calendar_profile")
        if calendar_id:
            cnode = f"calendar:{calendar_id}"
            if cnode not in nodes:
                nodes[cnode] = f"calendar {calendar_id}"
            add_edge(edges, dnode, cnode)

        result_node = f"result:{did}"
        nodes[result_node] = f"result {did}"
        add_edge(edges, dnode, result_node)
        if calendar_id:
            add_edge(edges, f"calendar:{calendar_id}", result_node)

    return nodes, edges


def print_adjacency(nodes: dict[str, str], edges: dict[str, set[str]]) -> None:
    print("Adjacency list")
    print("==============")
    for node_id in sorted(nodes):
        print(f"{node_id} [{nodes[node_id]}]")
        for target in sorted(edges.get(node_id, set())):
            print(f"  -> {target} [{nodes.get(target, target)}]")


def print_dot(nodes: dict[str, str], edges: dict[str, set[str]]) -> None:
    print("\nDOT")
    print("===")
    print("digraph Delais {")
    for node_id in sorted(nodes):
        label = nodes[node_id].replace('"', '\\"')
        print(f'  "{node_id}" [label="{label}"];')
    for src in sorted(edges):
        for dst in sorted(edges[src]):
            print(f'  "{src}" -> "{dst}";')
    print("}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "spec_path",
        nargs="?",
        default="rules/criminal_procedure/sample.yaml",
        help="Path to the YAML rules/question spec.",
    )
    args = parser.parse_args()

    spec = load_spec(Path(args.spec_path))
    nodes, edges = build_graph(spec)
    print_adjacency(nodes, edges)
    print_dot(nodes, edges)


if __name__ == "__main__":
    main()
