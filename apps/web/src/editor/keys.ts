const NAMES: Record<number, string> = {
  1: 'Left click', 2: 'Right click', 4: 'Middle click', 5: 'Mouse 4', 6: 'Mouse 5', 8: 'Backspace', 9: 'Tab', 13: 'Enter',
  16: 'Shift', 17: 'Ctrl', 18: 'Alt', 20: 'Caps Lock', 27: 'Esc', 32: 'Space', 160: 'Left Shift', 161: 'Right Shift',
  162: 'Left Ctrl', 163: 'Right Ctrl', 164: 'Left Alt', 165: 'Right Alt',
};

/** Windows virtual-key code -> readable name. */
export function keyName(vk: number) {
  if (NAMES[vk]) return NAMES[vk];
  if ((vk >= 48 && vk <= 57) || (vk >= 65 && vk <= 90)) return String.fromCharCode(vk);
  if (vk >= 112 && vk <= 135) return 'F' + (vk - 111);
  return 'Key ' + vk;
}
