# Calorie & Macro Calculator

A short calorie and macro calculator in plain HTML, CSS and JavaScript. There is no build step: open `index.html`, or serve the folder with GitHub Pages.

## How the numbers work

| Step | Formula |
| --- | --- |
| BMR (Mifflin-St Jeor) | `10 × kg + 6.25 × cm − 5 × age`, then `+5` (male) or `−161` (female) |
| BMR with body fat % (Katch-McArdle) | `370 + 21.6 × lean kg` |
| Lifting | `hours per week × 4 kcal × kg ÷ 7` per day |
| TDEE | `BMR × (1.2 + 0.025 per 1,000 daily steps) + lifting` |
| Goal | Lose −10% / −20% / −30% (slow / default / fast), maintain 0, gain +10% |
| Protein | 2.0 / 1.6 / 1.8 g per kg (lose / maintain / gain), based on at most the weight for BMI 30 and at most 40% of calories |
| Fats | 27% of calories |
| Carbs | The remaining calories |

Weight-loss targets don't go below 1,200 kcal (female) or 1,500 kcal (male), unless maintenance is already lower. If BMI is under 18.5, the calculator shows maintenance instead of a deficit. The calculator is for adults, so the minimum age is 18.

All of these live in the "Calculation" section at the top of `app.js`. The pixel-art icons are text grids in `pixels.js`.

## Keyboard

- `Enter` selects the focused option, or continues once one is selected; `Shift+Enter` goes back
- Arrow keys change the selected option, `↑` `↓` change a number, `←` `→` move a slider; `1`–`3` select an option directly
