// PR توثيق بس؟ بياخد أسماء ملفات من stdin (سطر لكل ملف) وبيطبع true لو كلها جوه docs/ أو .md، وغير كده (أو من غير ولا ملف) false.
// مستخدم في .github/workflows/quality.yml عشان PR التوثيق يتخطى e2e. أي شك بيروح لـ false، يعني e2e يشتغل.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function docsOnly(files) {
  return files.length > 0 && files.every((f) => f.startsWith('docs/') || f.endsWith('.md'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(docsOnly(readFileSync(0, 'utf8').split('\n').filter(Boolean)));
}
