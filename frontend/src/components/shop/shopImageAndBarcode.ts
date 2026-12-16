/**
 * Compress any image file (mobile camera / gallery photo) on the client
 * to a lightweight JPEG (~25KB - 65KB) so uploads are super fast and DB storage stays minimal.
 */
export async function compressImageToBase64(
    file: File,
    maxDimension = 600,
    quality = 0.72,
): Promise<{ dataUrl: string; mimeType: string; sizeKb: number }> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Failed to read image file'));
        reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error('Invalid image file'));
            img.onload = () => {
                let { width, height } = img;
                if (width > maxDimension || height > maxDimension) {
                    if (width >= height) {
                        height = Math.round((height * maxDimension) / width);
                        width = maxDimension;
                    } else {
                        width = Math.round((width * maxDimension) / height);
                        height = maxDimension;
                    }
                }
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    reject(new Error('Canvas not supported'));
                    return;
                }
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, width, height);
                ctx.drawImage(img, 0, 0, width, height);
                const dataUrl = canvas.toDataURL('image/jpeg', quality);
                const sizeKb = Math.round((dataUrl.length * 3) / 4 / 1024);
                resolve({ dataUrl, mimeType: 'image/jpeg', sizeKb });
            };
            img.src = String(reader.result || '');
        };
        reader.readAsDataURL(file);
    });
}

// ─── Pure Zero-Dependency Code 128B Vector SVG Barcode Generator ──────────────

const CODE128_PATTERNS: string[] = [
    '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
    '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
    '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
    '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
    '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
    '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
    '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
    '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
    '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
    '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
    '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

/**
 * Generates a crisp, scannable Code128B SVG string for any Product ID (e.g. PRD-1001).
 */
export function generateCode128Svg(rawText: string, height = 44): string {
    const text = (rawText || 'PRD-1000').replace(/[^\x20-\x7E]/g, '');
    const codes: number[] = [104]; // Start Code B
    let checksum = 104;

    for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i) - 32;
        if (code >= 0 && code <= 95) {
            codes.push(code);
            checksum += code * (i + 1);
        }
    }
    codes.push(checksum % 103);
    codes.push(106); // Stop pattern

    const quietZone = 10;
    let x = quietZone;
    const rects: string[] = [];

    for (const c of codes) {
        const pattern = CODE128_PATTERNS[c];
        if (!pattern) continue;
        for (let i = 0; i < pattern.length; i++) {
            const w = parseInt(pattern[i], 10);
            if (i % 2 === 0) {
                rects.push(`<rect x="${x}" y="0" width="${w}" height="${height}" fill="#000000" />`);
            }
            x += w;
        }
    }

    const totalWidth = x + quietZone;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${height}" width="100%" height="${height}" preserveAspectRatio="none">${rects.join('')}</svg>`;
}
