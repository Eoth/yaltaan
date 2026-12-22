"""Makes the README's two pictures from the frames render.ts draws: the animation, and a still of the third frame for
a reader who asked for less motion. A file over BUDGET bytes is refused rather than kept.

    python3 assemble.py <output directory> <frame.png>...
"""
import sys
from pathlib import Path

from PIL import Image

BUDGET = 150_000
FRAME_MS = 5_000
STILL = 2


def main():
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    frames = [Image.open(path).convert("RGB") for path in sys.argv[2:]]
    animation = out / "registration.webp"
    still = out / "registration-still.webp"
    frames[0].save(
        animation, save_all=True, append_images=frames[1:], duration=FRAME_MS, loop=0, lossless=True, method=6
    )
    frames[STILL].save(still, lossless=True, method=6)
    over = False
    for path in (animation, still):
        size = path.stat().st_size
        print(f"{path.name}: {size} bytes")
        over = over or size > BUDGET
    if over:
        sys.exit(f"over the budget of {BUDGET} bytes")


if __name__ == "__main__":
    main()
