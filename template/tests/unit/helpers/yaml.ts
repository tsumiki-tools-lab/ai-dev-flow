// テストの中だけで使う、このリポジトリの自動実行の設定が読めるだけの小さなYAMLの読み取り。
// 対応する書き方：入れ子の名前と値、「- 」の並び、「|」の複数行、[a, b]、引用符、注の行。
// 部品（npm）を足さないために置く。もとになる設計：docs/features/反映とログイン.md（11章の10、12章）

export type Yaml = string | Yaml[] | { [key: string]: Yaml };

type Line = { indent: number; text: string; raw: string };

function scalar(text: string): Yaml {
  const value = text.replace(/\s+#[^'"}]*$/, "").trim();
  if (value.startsWith("[")) return value.slice(1, -1).split(",").map((part) => scalar(part));
  if (/^'.*'$/.test(value)) return value.slice(1, -1).replaceAll("''", "'");
  if (/^".*"$/.test(value)) return JSON.parse(value) as string;
  return value;
}

export function parseYaml(source: string): { [key: string]: Yaml } {
  const lines: Line[] = source.split("\n").map((raw) => ({
    indent: raw.length - raw.trimStart().length,
    text: raw.trim(),
    raw,
  }));
  let position = 0;
  const skippable = (line: Line) => line.text === "" || line.text.startsWith("#");
  const peek = () => {
    while (position < lines.length && skippable(lines[position])) position += 1;
    return lines[position];
  };

  function block(minIndent: number): Yaml {
    const first = peek();
    if (!first || first.indent < minIndent) return "";
    const indent = first.indent;
    if (first.text.startsWith("- ")) {
      const list: Yaml[] = [];
      for (let line = peek(); line && line.indent === indent && line.text.startsWith("- "); line = peek()) {
        const rest = line.text.slice(2);
        if (/^[^'"[]+?:(\s|$)/.test(rest)) {
          lines[position] = { indent: indent + 2, text: rest, raw: line.raw };
          list.push(block(indent + 2));
        } else {
          position += 1;
          list.push(scalar(rest));
        }
      }
      return list;
    }
    const map: { [key: string]: Yaml } = {};
    for (let line = peek(); line && line.indent === indent && !line.text.startsWith("- "); line = peek()) {
      const match = /^([^:]+):(?:\s+(.*))?$/.exec(line.text);
      if (!match) throw new Error(`読めない行: ${line.raw}`);
      const [, key, rest = ""] = match;
      position += 1;
      if (rest === "|") {
        const body: string[] = [];
        let bodyIndent = 0;
        while (position < lines.length && (lines[position].text === "" || lines[position].indent > indent)) {
          bodyIndent ||= lines[position].indent;
          body.push(lines[position].raw.slice(bodyIndent));
          position += 1;
        }
        map[key] = `${body.join("\n").replace(/\n+$/, "")}\n`;
      } else if (rest === "" || rest.startsWith("#")) {
        map[key] = block(indent + 1);
      } else {
        map[key] = scalar(rest);
      }
    }
    return map;
  }

  return block(0) as { [key: string]: Yaml };
}
