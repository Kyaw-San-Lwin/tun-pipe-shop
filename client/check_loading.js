import { readdirSync, readFileSync } from "fs";

const pagesDir = "src/pages";
const files = readdirSync(pagesDir).filter((f) => f.endsWith(".jsx"));

for (const file of files) {
  const content = readFileSync(`${pagesDir}/${file}`, "utf8");
  const hasLoading = content.includes("setLoading(true)");
  const hasFinally = content.includes("setLoading(false)");

  if (hasLoading && !hasFinally) {
    console.log(`MISSING setLoading(false): ${file}`);
  } else if (hasLoading && hasFinally) {
    console.log(`OK: ${file}`);
  }
}
