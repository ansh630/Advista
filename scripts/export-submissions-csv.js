const fs = require("fs/promises");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const DATA_DIR = path.join(ROOT, "data");
const SUBMISSIONS_FILE = path.join(DATA_DIR, "submissions.jsonl");
const SUBMISSIONS_CSV_FILE = path.join(DATA_DIR, "submissions.csv");
const CSV_COLUMNS = ["createdAt", "name", "email", "message", "source", "id"];

function escapeCsvValue(value) {
  const text = String(value || "");
  return `"${text.replace(/"/g, '""')}"`;
}

async function main() {
  const file = await fs.readFile(SUBMISSIONS_FILE, "utf8").catch((error) => {
    if (error.code === "ENOENT") {
      return "";
    }
    throw error;
  });

  const submissions = file
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));

  const rows = [
    CSV_COLUMNS.join(","),
    ...submissions.map((submission) =>
      CSV_COLUMNS.map((column) => escapeCsvValue(submission[column])).join(",")
    )
  ];

  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(SUBMISSIONS_CSV_FILE, `${rows.join("\n")}\n`, "utf8");

  console.log(`Exported ${submissions.length} submissions to ${SUBMISSIONS_CSV_FILE}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
