// Character Forge's stages in plain words, for the Characters room (Simple) and in pipeline terms (Pro).
// Same order and ids as scripts/eraclash3d/forge.ts STAGES.

export const FORGE_STEPS: { id: string; title: string; what: { simple: string; pro: string } }[] = [
  { id: 'intake', title: 'Read the art', what: { simple: 'Finds the front, side and back on the turnaround, and the face on the portrait.', pro: 'MediaPipe landmarks, sheet views, soles/chin rows, flat-lay pieces (SAM).' } },
  { id: 'context', title: 'Understand who it is', what: { simple: 'Works out the outfit’s tradition and the kind of character from the art and its notes.', pro: 'Heritage codex archetype + tradition, museum/Atlas references → context.json.' } },
  { id: 'build', title: 'Build the body and outfit', what: { simple: 'Makes the body to the right height and build, and dresses it.', pro: 'Human anatomy, wardrobe kit, hair system, weapons → character GLB + kit.' } },
  { id: 'fit-head', title: 'Match the head', what: { simple: 'Shapes the head until its outline matches the art from every side.', pro: 'Head warp passes against the views’ outlines (head IoU).' } },
  { id: 'parts', title: 'Find the parts in the art', what: { simple: 'Cuts the art into its parts so each one can be checked on its own.', pro: 'SAM part masks per view (forgeFidelity --parts).' } },
  { id: 'fit-body', title: 'Fit the body', what: { simple: 'Adjusts the body so its shape lines up with the drawing.', pro: 'forgeArmourFit --body rounds → body_fit.json.' } },
  { id: 'fit-armour', title: 'Fit the outfit', what: { simple: 'Adjusts each piece of clothing and armour to match the art.', pro: 'forgeArmourFit rounds → armour_fit.json.' } },
  { id: 'paint', title: 'Paint from the art', what: { simple: 'Paints the character with the colours the turnaround draws.', pro: 'Projected painting from the sheet (forgeFidelity --paint).' } },
  { id: 'score', title: 'Score against the art', what: { simple: 'Measures how close it is to the art, view by view and part by part.', pro: 'Shape + colour IoU per view and part against the gates → report.md.' } },
];
