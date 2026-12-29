export const MAX_FILE_LINES = 650;
export const MAX_CSS_LINES = 2000;
export const MAX_LINE_WIDTH = 120;

export function lineLimit(file) {
  return file === 'style.css' ? MAX_CSS_LINES : MAX_FILE_LINES;
}
