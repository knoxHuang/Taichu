export const select = (rows, last, mode) => rows.filter(row =>
  mode === 'equal' ? row.seq >= last : Number(row.seq) > Number(last)
);
