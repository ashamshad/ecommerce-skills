#!/bin/zsh
# Asks Codex (built-in image generation) to engrave the TS monogram on the nib in a product photo,
# changing nothing else. Writes <work dir>/out/<name>-ts.png plus the prompt and Codex log.
#
# Usage: edit-nib-with-codex.sh <work dir> <name> <target photo> <TS nib reference photo> "<what the nib should look like>"
# Reference: the pen's own TS nib close-up (usually photo 2 on the product page).
# Lesson (2026-11-29): on black nibs, ask for DARK recessed engraving; Codex otherwise draws a white/silver monogram.
set -e
work=${1:A}; name=$2; target=${3:A}; ref=${4:A}; nib=$5
mkdir -p "$work/out"
cd "$work"
cat > prompt-$name.txt <<PROMPT
Use your image generation tool to edit the FIRST attached image, a product photo of a fountain pen.

Change ONLY the nib: $nib The engraving must be the cursive "TS" script monogram exactly as it appears on the nib in the SECOND attached image (a close-up of the same pen's real nib), placed on the nib shoulder near the grip, engraved in the nib's own metal finish.

Everything else must stay identical: same pen, cap, clip, grip, trim, box, ink bottle, angle, lighting, shadows, background and framing (keep the same aspect ratio). Do not add text, watermarks or logos anywhere else. Photorealistic e-commerce product photo.

Save the final image as out/$name-ts.png in the current directory (generate it with your tool, then copy the generated file there). Reply with only the saved path.
PROMPT
codex exec --skip-git-repo-check -s workspace-write -C . -i "$target" -i "$ref" - < prompt-$name.txt > log-$name.txt 2>&1
ls -la out/$name-ts.png
