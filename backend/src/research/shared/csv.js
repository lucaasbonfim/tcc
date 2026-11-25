export function csvCell(value) {
  let result = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  if (/^[=+\-@\t\r\n]/.test(result)) result = `'${result}`;
  return `"${result.replaceAll('"','""')}"`;
}
