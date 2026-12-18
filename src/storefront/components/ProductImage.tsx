import React from 'react';
import { useImageSet } from '../../context/CatalogContext';
import { offeredWidths, variantSrcSet, variantUrl, type ImageSet } from '../../lib/imageSets';
import { imageSrcSet, isStorePhoto, sizedImage, type ImageWidth } from '../../lib/imageUrl';

export interface ProductImageProps {
  src: string | undefined | null;
  alt?: string;
  /** `sizes` for the srcset (how wide the image is drawn). */
  sizes?: string;
  /** The first-screen product image: high priority, never lazy. Everything else is lazy + async. */
  eager?: boolean;
  /** Largest copy worth offering (e.g. 400 for small thumbnails). */
  maxWidth?: number;
  /** Older photos without pre-made sizes: the /img width(s) to use (Phase 4H3 behaviour). */
  fallbackWidths?: readonly ImageWidth[];
  /** Blur placeholder behind the photo (off where the photo is drawn with `contain`). */
  placeholder?: boolean;
  width?: number;
  height?: number;
  /**
   * Leave out width/height: for an image whose box the CSS sizes in % of a flex card, where the
   * attributes change the layout. Its natural width then comes from `sizes` (as a plain <img> of
   * that width before Phase 4K-2).
   */
  noDimensions?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Phase 4K-2: a product photo. With pre-generated sizes (product `imageSets`): <picture> with
 * AVIF / WebP sources and a JPEG (or PNG for cut-outs) fallback, srcset + sizes, the photo's real
 * width/height (no layout shift) and a blurred placeholder until it loads. Without them: a plain
 * <img> through the /img resizer, as before. The <picture> box is `display: contents`, so the page
 * lays out exactly as with a bare <img>. Same markup on the server and in the browser.
 */
export const ProductImage: React.FC<ProductImageProps> = (props) => {
  const set = useImageSet(props.src || undefined);
  return <ProductImageView {...props} set={set} />;
};

/** The markup, given the set (exported for the server's preload logic and tests). */
export const ProductImageView: React.FC<ProductImageProps & { set: ImageSet | undefined }> = ({
  src,
  set,
  alt = '',
  sizes = '100vw',
  eager = false,
  maxWidth,
  fallbackWidths = [640],
  placeholder = true,
  width,
  height,
  noDimensions,
  className,
  style
}) => {
  if (!src) return null;
  const loading = {
    loading: eager ? ('eager' as const) : ('lazy' as const),
    decoding: 'async' as const,
    ...(eager ? { fetchPriority: 'high' as const } : {})
  };
  if (!set) {
    const ws = fallbackWidths;
    const srcSet = ws.length > 1 ? imageSrcSet(src, ws) : undefined;
    return (
      <img
        src={sizedImage(src, ws[ws.length - 1])}
        srcSet={srcSet}
        sizes={srcSet && isStorePhoto(src) ? sizes : undefined}
        alt={alt}
        width={width}
        height={height}
        className={className}
        style={style}
        {...loading}
      />
    );
  }
  const ws = offeredWidths(set, maxWidth);
  const formats = set.variants.formats;
  const fallback = formats[formats.length - 1];
  const blur: React.CSSProperties =
    placeholder && !set.alpha && set.placeholder
      ? { backgroundImage: `url("${set.placeholder}")`, backgroundSize: 'cover', backgroundPosition: 'center', backgroundRepeat: 'no-repeat' }
      : {};
  return (
    <picture className="pimg">
      {formats.slice(0, -1).map((f) => (
        <source key={f} type={`image/${f}`} srcSet={variantSrcSet(set, f, ws)} sizes={sizes} />
      ))}
      <img
        src={variantUrl(set, ws[ws.length - 1], fallback)}
        srcSet={variantSrcSet(set, fallback, ws)}
        sizes={sizes}
        alt={alt}
        width={noDimensions ? undefined : width ?? set.w}
        height={noDimensions ? undefined : height ?? set.h}
        className={className}
        style={{ ...blur, ...style }}
        {...loading}
      />
    </picture>
  );
};
