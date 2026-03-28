#!/usr/bin/env python3

"""Render the sample delay DAG as an SVG image."""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any

from print_dag import build_graph, load_spec


NODE_WIDTH = 240
NODE_HEIGHT = 56
LAYER_GAP = 120
ROW_GAP = 28
PADDING_X = 40
PADDING_Y = 40


def classify(node_id: str) -> str:
    if node_id.startswith("prompt:"):
        return "prompt"
    if node_id.startswith("fact:"):
        return "fact"
    if node_id.startswith("trigger:"):
        return "trigger"
    if node_id.startswith("case:"):
        return "case"
    if node_id.startswith("deadline:"):
        return "deadline"
    if node_id.startswith("calendar:"):
        return "calendar"
    if node_id.startswith("result:"):
        return "result"
    return "other"


def compute_positions(nodes: dict[str, str]) -> dict[str, tuple[int, int]]:
    layers = ["prompt", "fact", "trigger", "case", "deadline", "calendar", "result"]
    grouped: dict[str, list[str]] = {layer: [] for layer in layers}

    for node_id in sorted(nodes):
        kind = classify(node_id)
        if kind in grouped:
            grouped[kind].append(node_id)

    positions: dict[str, tuple[int, int]] = {}
    for layer_index, layer_name in enumerate(layers):
        x = PADDING_X + layer_index * (NODE_WIDTH + LAYER_GAP)
        y = PADDING_Y
        for node_id in grouped[layer_name]:
            positions[node_id] = (x, y)
            y += NODE_HEIGHT + ROW_GAP
    return positions


def canvas_size(positions: dict[str, tuple[int, int]]) -> tuple[int, int]:
    max_x = max(x for x, _ in positions.values()) + NODE_WIDTH + PADDING_X
    max_y = max(y for _, y in positions.values()) + NODE_HEIGHT + PADDING_Y
    return max_x, max_y


def node_style(kind: str) -> tuple[str, str]:
    styles = {
        "prompt": ("#FEF3C7", "#D97706"),
        "fact": ("#DBEAFE", "#2563EB"),
        "trigger": ("#EDE9FE", "#7C3AED"),
        "case": ("#DCFCE7", "#16A34A"),
        "deadline": ("#D1FAE5", "#059669"),
        "calendar": ("#FCE7F3", "#DB2777"),
        "result": ("#FEE2E2", "#DC2626"),
        "other": ("#E5E7EB", "#6B7280"),
    }
    return styles.get(kind, styles["other"])


def escape_xml(text: str) -> str:
    return (
        text.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def render_svg(
    nodes: dict[str, str], edges: dict[str, set[str]], output_path: Path
) -> None:
    positions = compute_positions(nodes)
    width, height = canvas_size(positions)

    parts: list[str] = []
    parts.append(
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" '
        f'viewBox="0 0 {width} {height}" role="img" aria-label="Delais DAG">'
    )
    parts.append(
        '<style>'
        "text { font-family: Arial, sans-serif; fill: #111827; }"
        ".title { font-size: 26px; font-weight: 700; }"
        ".label { font-size: 13px; font-weight: 600; }"
        ".caption { font-size: 11px; fill: #4B5563; }"
        ".edge { stroke: #94A3B8; stroke-width: 2; fill: none; opacity: 0.9; }"
        '</style>'
    )
    parts.append(f'<rect width="{width}" height="{height}" fill="#F8FAFC" />')
    parts.append(f'<text class="title" x="{PADDING_X}" y="28">Delais DAG</text>')

    layer_labels = ["Prompts", "Facts", "Triggers", "Legal Cases", "Deadlines", "Calendars", "Results"]
    for layer_name, layer_index in zip(layer_labels, range(len(layer_labels))):
        x = PADDING_X + layer_index * (NODE_WIDTH + LAYER_GAP)
        parts.append(f'<text class="caption" x="{x}" y="52">{layer_name}</text>')

    for src in sorted(edges):
        src_x, src_y = positions[src]
        start_x = src_x + NODE_WIDTH
        start_y = src_y + NODE_HEIGHT / 2
        for dst in sorted(edges[src]):
            dst_x, dst_y = positions[dst]
            end_x = dst_x
            end_y = dst_y + NODE_HEIGHT / 2
            mid_x = (start_x + end_x) / 2
            path = (
                f"M {start_x} {start_y} "
                f"C {mid_x} {start_y}, {mid_x} {end_y}, {end_x} {end_y}"
            )
            parts.append(f'<path class="edge" d="{path}" />')
            parts.append(
                f'<polygon points="{end_x},{end_y} {end_x-8},{end_y-4} {end_x-8},{end_y+4}" '
                f'fill="#94A3B8" />'
            )

    for node_id in sorted(nodes):
        x, y = positions[node_id]
        kind = classify(node_id)
        fill, stroke = node_style(kind)
        _, short_label = nodes[node_id].split(" ", 1)

        parts.append(
            f'<rect x="{x}" y="{y}" width="{NODE_WIDTH}" height="{NODE_HEIGHT}" '
            f'rx="14" fill="{fill}" stroke="{stroke}" stroke-width="2" />'
        )
        parts.append(
            f'<text class="caption" x="{x + 14}" y="{y + 20}">{escape_xml(kind.upper())}</text>'
        )
        parts.append(
            f'<text class="label" x="{x + 14}" y="{y + 40}">{escape_xml(short_label)}</text>'
        )

    parts.append("</svg>")
    output_path.write_text("\n".join(parts), encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "spec_path",
        nargs="?",
        default="rules/criminal_procedure/sample.yaml",
        help="Path to the YAML rules/question spec.",
    )
    parser.add_argument(
        "--output",
        default="docs/dag.svg",
        help="Path to the SVG file to generate.",
    )
    args = parser.parse_args()

    spec = load_spec(Path(args.spec_path))
    nodes, edges = build_graph(spec)
    output_path = Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    render_svg(nodes, edges, output_path)
    print(output_path)


if __name__ == "__main__":
    main()
