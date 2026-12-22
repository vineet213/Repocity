import { useState } from 'react';
import { formatDay } from '../lib/format.ts';
import { download, makePostcard, pictureSize, POSTCARD, postcardFileName, type PostcardShape } from '../lib/postcard.ts';
import type { CityModel } from '../state/cityModel.ts';
import { badgeFor } from '../lib/route.ts';
import { usePicture } from '../state/picture.ts';
import { nameOfTime, useTime } from '../state/timeOfDay.ts';
import { CopyButton } from './CopyButton.tsx';
import { Panel } from './Panel.tsx';

const SHAPES: readonly { shape: PostcardShape; label: string }[] = [
  { shape: 'landscape', label: 'Save landscape' },
  { shape: 'square', label: 'Save square' },
];

export function PicturePanel({ city }: { city: CityModel }) {
  const take = usePicture((state) => state.take);
  const time = useTime((state) => state.time);
  const [status, setStatus] = useState<'ready' | 'saved' | 'failed'>('ready');
  const { meta } = city.snapshot;
  const caption = `${formatDay(meta.fetchedAt)}, ${nameOfTime(time).toLowerCase()}`;

  const save = async (shape: PostcardShape): Promise<void> => {
    if (!take) return;
    try {
      const postcard = await makePostcard(take(pictureSize(shape)), shape, { ref: meta, text: caption });
      download(postcard, postcardFileName(meta, shape));
      setStatus('saved');
    } catch {
      setStatus('failed');
    }
  };

  return (
    <Panel title="Save picture" subject="picture">
      <p>Saves what the camera sees now as a postcard, without the interface. Move the camera or change the hour first if you like.</p>
      <p className="quiet">Caption: {caption}</p>
      <ul className="picture-shapes">
        {SHAPES.map(({ shape, label }) => (
          <li key={shape}>
            <button type="button" className="button" disabled={!take} onClick={() => void save(shape)}>{label}</button>
            <span className="quiet">{POSTCARD[shape].width} by {POSTCARD[shape].height} pixels, PNG</span>
          </li>
        ))}
      </ul>
      <p aria-live="polite" className={status === 'failed' ? 'problem' : 'quiet'}>
        {status === 'saved' && 'Saved to your downloads.'}
        {status === 'failed' && 'The picture could not be made. Try the other shape, or close other tabs to free memory.'}
      </p>
      <section className="block">
        <h3>Badge for a README</h3>
        <p className="quiet">A small sign that says “View as a city” and links here.</p>
        <p><CopyButton label="badge" text={badgeFor(meta)} /></p>
      </section>
    </Panel>
  );
}
