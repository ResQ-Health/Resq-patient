import { useCatalog } from '../data/queries';
import { scanPhoto } from './media';

/** scanPhoto with the catalogue's photos (D165). Re-renders when the catalogue arrives. */
export function useScanPhoto(): (scanType: string | undefined | null) => string {
  const cat = useCatalog();
  const photos = cat.data?.photos;
  return (t) => scanPhoto(t, photos);
}
