import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { cx } from '@tessera/shared/ui.jsx';

// Pure black on white, error-correction M and the standard 4-module quiet zone: the
// combination phone cameras and laser scanners read most reliably. SVG keeps it sharp at any size.
const OPTIONS = { errorCorrectionLevel: 'M', margin: 4, color: { dark: '#000000', light: '#ffffff' } };

export default function QrCode({ value, label, className }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    let alive = true;
    QRCode.toString(value, { ...OPTIONS, type: 'svg' }).then((s) => alive && setSvg(s));
    return () => {
      alive = false;
    };
  }, [value]);
  return <div role="img" aria-label={label} className={cx('aspect-square bg-white [&>svg]:block [&>svg]:size-full', className)} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export async function downloadQr(value, filename) {
  const url = await QRCode.toDataURL(value, { ...OPTIONS, width: 1024 });
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
}
