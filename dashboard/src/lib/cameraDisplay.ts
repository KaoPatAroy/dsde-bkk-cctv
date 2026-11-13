const truncatedThaiSuffixes = [
  /-ด้านถนน[^-]*$/u,
  /-ด้านถ[^-]*$/u,
  /-(?:ถนน|ถน|ถ)$/u,
  /-ฝั่งขา$/u,
  /-ตรงข้$/u,
  /ขึ้นสะพ$/u,
]

export function displayCameraLocation(nameTh: string) {
  const source = nameTh.trim()
  const cleaned = truncatedThaiSuffixes.reduce((value, pattern) => value.replace(pattern, ''), source).replace(/[-–—\s]+$/u, '').trim()
  return cleaned || source
}
