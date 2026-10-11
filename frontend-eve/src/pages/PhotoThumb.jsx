// Una foto en una lista o grilla: la miniatura (320 px, liviana); si no
// está (ej. una foto subida antes de las miniaturas), la grande.
function PhotoThumb({ thumbUrl, url, alt = '', ...props }) {
  return (
    <img
      src={thumbUrl || url}
      alt={alt}
      loading="lazy"
      onError={(e) => {
        const img = e.currentTarget
        if (!url || img.dataset.fallback) return
        img.dataset.fallback = '1'
        img.src = url
      }}
      {...props}
    />
  )
}

export default PhotoThumb
