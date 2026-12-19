// Terminal approximation of assets/tria.png. No runtime image decoder.
export const knot = [
  "⠀⠀⠀⣠⡶⢷⣄⠀⠀⠀",
  "⠀⠀⠈⢿⣀⣀⣿⠁⠀⠀",
  "⢀⡾⠛⠹⣯⣽⠇⠛⢷⡀",
  "⠺⠷⠶⡶⠋⠛⢦⠶⠾⠗",
].join("\n");
export function showKnot(width, env = process.env) {
  return width >= 62 && env.TERM !== "dumb" && env.TRIA_LOGO !== "0";
}
