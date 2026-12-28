// the print: the streets between tall buildings lifted, a little more colour, blacks kept
export const GRADE = "curves=all='0/0 0.12/0.17 0.3/0.40 0.6/0.70 1/1',eq=saturation=1.14:contrast=1.03";
/** by shot: near the ground a low sun leaves road and trees in the dark, and they are lifted; from high up the haze lies over everything, and is cut through. Night keeps its dark. */
export const gradeOf = (shot, night = false) => night ? GRADE : /^(wide|high)/.test(shot) ? "curves=all='0/0 0.18/0.13 0.4/0.42 0.62/0.72 0.85/0.93 1/1',eq=saturation=1.28" : `curves=all='0/0 0.06/0.085 0.2/0.27 0.5/0.56 1/1',${GRADE}`;
