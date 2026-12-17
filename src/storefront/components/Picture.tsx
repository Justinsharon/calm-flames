import React from 'react';
import { isBackdrop, type ImageSource } from '../lib/backdrops';
import { FULL_WIDTHS, imageSrcSet, sizedImage, type ImageWidth } from '../../lib/imageUrl';

/**
 * <picture> for a bundled backdrop (AVIF → WebP → JPEG, responsive widths) or a plain <img> for a
 * URL. `eager` marks the first screen's image (high priority, not lazy); everything else is lazy.
 * Store photos (Firebase Storage) come resized (`widths`; one width = a single fixed size).
 */
export const Picture: React.FC<{
  image: ImageSource;
  eager?: boolean;
  sizes?: string;
  className?: string;
  style?: React.CSSProperties;
  alt?: string;
  widths?: readonly ImageWidth[];
}> = ({ image, eager = false, sizes = '100vw', className, style, alt = '', widths = FULL_WIDTHS }) => {
  const common = {
    alt,
    className,
    style,
    loading: eager ? ('eager' as const) : ('lazy' as const),
    decoding: 'async' as const,
    fetchPriority: eager ? ('high' as const) : ('low' as const)
  };
  if (!isBackdrop(image)) {
    const set = widths.length > 1 ? imageSrcSet(image, widths) : undefined;
    return <img src={sizedImage(image, widths[widths.length - 1])} srcSet={set} sizes={set ? sizes : undefined} {...common} />;
  }
  return (
    <picture>
      <source type="image/avif" srcSet={image.avif} sizes={sizes} />
      <source type="image/webp" srcSet={image.webp} sizes={sizes} />
      <img src={image.src} srcSet={image.jpg} sizes={sizes} width={image.width} height={image.height} {...common} />
    </picture>
  );
};
