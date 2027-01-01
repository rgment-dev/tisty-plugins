const named = (one) => (typeof one === "string" ? one : [one.signInAt, one.keyFrom, ...one.hosts].join(" "));

export function asking(asked, told) {
  const classes = new Map(told.map((one) => [one.id, one.class]));
  return asked.map((one) => {
    const reach = ["hosts", "accounts", "programs", "folder", "list", "on"]
      .filter((field) => one[field] !== undefined)
      .map((field) => ` [${field}: ${[one[field]].flat().map(named).join(", ")}]`);
    return `${classes.get(one.id).padEnd(8)} ${one.id}${reach.join("")}${one.required ? "" : " (optional)"}: ${one.why}`;
  });
}
