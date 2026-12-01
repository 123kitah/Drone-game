"""Generates the PWA icons. Run: python3 scripts/make-icons.py  (needs Pillow)"""
from PIL import Image, ImageDraw

def drone(size, padding):
    img = Image.new("RGBA", (size, size), (11, 18, 32, 255))
    d = ImageDraw.Draw(img)
    # soft teal glow
    for i in range(18, 0, -1):
        r = size * 0.5 * i / 18
        a = int(70 * (1 - i / 18))
        d.ellipse([size / 2 - r, size / 2 - r, size / 2 + r, size / 2 + r], fill=(32, 211, 194, a))
    s = size - 2 * padding
    cx = cy = size / 2
    arm = s * 0.30
    rotor = s * 0.17
    d.line([cx - arm, cy - arm, cx + arm, cy + arm], fill=(220, 235, 255, 255), width=int(s * 0.05))
    d.line([cx + arm, cy - arm, cx - arm, cy + arm], fill=(220, 235, 255, 255), width=int(s * 0.05))
    for sx, sy in [(-1, -1), (1, -1), (-1, 1), (1, 1)]:
        x, y = cx + sx * arm, cy + sy * arm
        d.ellipse([x - rotor, y - rotor, x + rotor, y + rotor], fill=(77, 163, 255, 200), outline=(255, 255, 255, 255), width=max(2, int(s * 0.012)))
    body = s * 0.13
    d.ellipse([cx - body, cy - body, cx + body, cy + body], fill=(32, 211, 194, 255), outline=(11, 18, 32, 255), width=max(2, int(s * 0.015)))
    box = s * 0.07
    d.rectangle([cx - box, cy + body * 0.2, cx + box, cy + body * 0.2 + box * 1.6], fill=(200, 146, 79, 255))
    return img

drone(512, 70).save("public/icons/icon-512.png")
drone(192, 26).save("public/icons/icon-192.png")
drone(512, 150).save("public/icons/icon-maskable-512.png")   # extra padding: safe zone for round masks
drone(180, 22).convert("RGB").save("public/icons/apple-touch-icon.png")
print("icons written")
