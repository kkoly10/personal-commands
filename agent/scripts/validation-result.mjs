export function validationExitCode(rows) {
 return rows.some(row=>row.status==='fail') ? 1 : 0;
}
