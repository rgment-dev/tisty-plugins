/** Each permission as its manifest asks for it, with its class by Tisty's table and all it reaches: a person decides on this. */
export function asking(asked, told) {
  const classes = new Map(told.map((one) => [one.id, one.class]));
  return asked.map((one) => {
    const reach = ["hosts", "folder", "list", "on"]
      .filter((field) => one[field] !== undefined)
      .map((field) => ` [${field}: ${[one[field]].flat().join(", ")}]`);
    return `${classes.get(one.id).padEnd(8)} ${one.id}${reach.join("")}${one.required ? "" : " (optional)"}: ${one.why}`;
  });
}
