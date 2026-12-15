const NAMES: Record<number, string> = {
  1: 'Left click', 2: 'Right click', 4: 'Middle click', 5: 'Mouse 4', 6: 'Mouse 5', 8: 'Backspace', 9: 'Tab', 13: 'Enter',
  16: 'Shift', 17: 'Ctrl', 18: 'Alt', 19: 'Pause', 20: 'Caps Lock', 27: 'Esc', 32: 'Space',
  33: 'PgUp', 34: 'PgDn', 35: 'End', 36: 'Home', 37: '←', 38: '↑', 39: '→', 40: '↓', 45: 'Insert', 46: 'Delete',
  91: 'Win', 92: 'Win', 93: 'Menu', 106: 'Num *', 107: 'Num +', 108: 'Num Enter', 109: 'Num -', 110: 'Num .', 111: 'Num /',
  144: 'Num Lock', 145: 'Scroll Lock', 160: 'Left Shift', 161: 'Right Shift', 162: 'Left Ctrl', 163: 'Right Ctrl', 164: 'Left Alt', 165: 'Right Alt',
  // the symbol keys, as on a US keyboard
  186: ';', 187: '=', 188: ',', 189: '-', 190: '.', 191: '/', 192: '`', 219: '[', 220: '\\', 221: ']', 222: "'",
};

/** Windows virtual-key code -> readable name. */
export function keyName(vk: number) {
  if (NAMES[vk]) return NAMES[vk];
  if ((vk >= 48 && vk <= 57) || (vk >= 65 && vk <= 90)) return String.fromCharCode(vk);
  if (vk >= 96 && vk <= 105) return 'Num ' + (vk - 96);
  if (vk >= 112 && vk <= 135) return 'F' + (vk - 111);
  return 'Key ' + vk;
}
