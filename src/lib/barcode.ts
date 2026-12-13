// Pure TypeScript ISO/IEC 15417 Code 128 (Auto Code B / Code C) barcode encoder.
// Produces exact bar/space module widths with left & right quiet zones so SVG and
// Canvas labels are machine-readable by standard laser & camera barcode scanners.

export const CODE128_PATTERNS: readonly string[] = [
  '212222', // 0
  '222122', // 1
  '222221', // 2
  '121223', // 3
  '121322', // 4
  '131222', // 5
  '122213', // 6
  '122312', // 7
  '132212', // 8
  '221213', // 9
  '221312', // 10
  '231212', // 11
  '112232', // 12
  '122132', // 13
  '122231', // 14
  '113222', // 15
  '123122', // 16
  '123221', // 17
  '223211', // 18
  '221132', // 19
  '221231', // 20
  '213212', // 21
  '223112', // 22
  '312131', // 23
  '311222', // 24
  '321122', // 25
  '321221', // 26
  '312212', // 27
  '322112', // 28
  '322211', // 29
  '212123', // 30
  '212321', // 31
  '232121', // 32
  '111323', // 33
  '131123', // 34
  '131321', // 35
  '112313', // 36
  '132113', // 37
  '132311', // 38
  '211313', // 39
  '231113', // 40
  '231311', // 41
  '112133', // 42
  '112331', // 43
  '132131', // 44
  '113123', // 45
  '113321', // 46
  '133121', // 47
  '313121', // 48
  '211331', // 49
  '231131', // 50
  '213113', // 51
  '213311', // 52
  '213131', // 53
  '311123', // 54
  '311321', // 55
  '331121', // 56
  '312113', // 57
  '312311', // 58
  '332111', // 59
  '314111', // 60
  '221411', // 61
  '431111', // 62
  '111224', // 63
  '111422', // 64
  '121124', // 65
  '121421', // 66
  '141122', // 67
  '141221', // 68
  '112214', // 69
  '112412', // 70
  '122114', // 71
  '122411', // 72
  '142112', // 73
  '142211', // 74
  '241211', // 75
  '221114', // 76
  '413111', // 77
  '241112', // 78
  '134111', // 79
  '111242', // 80
  '121142', // 81
  '121241', // 82
  '114212', // 83
  '124112', // 84
  '124211', // 85
  '411212', // 86
  '421112', // 87
  '421211', // 88
  '212141', // 89
  '214121', // 90
  '412121', // 91
  '111143', // 92
  '111341', // 93
  '131141', // 94
  '114113', // 95
  '114311', // 96
  '411113', // 97
  '411311', // 98
  '113141', // 99  (Code C switch)
  '114131', // 100 (Code B switch)
  '311141', // 101 (Code A switch)
  '411131', // 102 (FNC1)
  '211412', // 103 (Start A)
  '211214', // 104 (Start B)
  '211232', // 105 (Start C)
  '2331112', // 106 (Stop)
] as const;

const CODE_C_SWITCH = 99;
const CODE_B_SWITCH = 100;
const START_B = 104;
const START_C = 105;
const STOP_CODE = 106;

export interface Code128Encoded {
  text: string;
  values: number[];
  checksum: number;
  quietZoneModules: number;
  rects: Array<{ x: number; w: number }>;
  totalWidth: number;
}

function sanitizeCode128Input(raw: string): string {
  const trimmed = String(raw || '').trim();
  const printable = Array.from(trimmed)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code <= 126;
    })
    .join('');
  return printable || 'EKTALLY-PARCEL';
}

function countLeadingDigits(str: string, startIdx: number): number {
  let count = 0;
  for (let i = startIdx; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      count += 1;
    } else {
      break;
    }
  }
  return count;
}

export function encodeCode128Bars(
  rawText: string,
  quietZoneModules = 10
): Code128Encoded {
  const text = sanitizeCode128Input(rawText);
  const qz = Math.max(0, Math.round(quietZoneModules));

  const values: number[] = [];
  let idx = 0;
  const initialDigits = countLeadingDigits(text, 0);

  // Use Start C if string starts with >=4 digits or is >=2 pure digits
  let mode: 'B' | 'C' =
    initialDigits >= 4 || (initialDigits === text.length && initialDigits >= 2)
      ? 'C'
      : 'B';
  values.push(mode === 'C' ? START_C : START_B);

  while (idx < text.length) {
    const digitsAhead = countLeadingDigits(text, idx);
    if (mode === 'C') {
      if (digitsAhead >= 2) {
        const pairVal = Number(text.slice(idx, idx + 2));
        values.push(pairVal);
        idx += 2;
      } else {
        values.push(CODE_B_SWITCH);
        mode = 'B';
      }
    } else {
      // In Code B, switch to Code C only when 4+ digits remain (or 2+ at very end if even)
      if (
        digitsAhead >= 4 &&
        (digitsAhead % 2 === 0 || digitsAhead >= 5)
      ) {
        // If odd run of >=5 digits, emit 1 digit in B first so remaining digits pair evenly
        if (digitsAhead % 2 === 1) {
          values.push(text.charCodeAt(idx) - 32);
          idx += 1;
        }
        values.push(CODE_C_SWITCH);
        mode = 'C';
      } else {
        values.push(text.charCodeAt(idx) - 32);
        idx += 1;
      }
    }
  }

  let weightedSum = values[0];
  for (let i = 1; i < values.length; i++) {
    weightedSum += i * values[i];
  }
  const checksum = weightedSum % 103;
  values.push(checksum, STOP_CODE);

  const rects: Array<{ x: number; w: number }> = [];
  let cursor = qz;
  for (const val of values) {
    const pattern = CODE128_PATTERNS[val] || CODE128_PATTERNS[0];
    for (let j = 0; j < pattern.length; j++) {
      const w = Number(pattern[j]);
      if (j % 2 === 0) {
        rects.push({ x: cursor, w });
      }
      cursor += w;
    }
  }

  return {
    text,
    values,
    checksum,
    quietZoneModules: qz,
    rects,
    totalWidth: cursor + qz,
  };
}
