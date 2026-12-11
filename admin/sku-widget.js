
const OWNER = 'tuanpb65cntt-DoAnCSN';
const REPO = 'shop-products';
const BRANCH = 'main';

let skuCache = null;
const reservedSkus = new Set();

// Tạo tiền tố từ tên sản phẩm.
function makePrefix(title) {
  const clean = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();

  // iPhone 17 Pro Max -> IP17
  const iphone = clean.match(/^IPHONE\s*(\d+)/);
  if (iphone) return `IP${iphone[1]}`;

  // Samsung Galaxy S25 -> SGS25
  const samsung = clean.match(
    /^SAMSUNG\s+GALAXY\s+([A-Z]?\d+)/
  );
  if (samsung) return `SG${samsung[1]}`;

  // Quy tắc dự phòng.
  const words = clean.match(/[A-Z0-9]+/g) || [];
  const modelIndex = words.findIndex(word => /\d/.test(word));

  if (modelIndex >= 0) {
    const brand = words
      .slice(0, modelIndex)
      .slice(0, 2)
      .map(word => word[0])
      .join('');

    return `${brand || words[0].slice(0, 2)}${words[modelIndex]}`;
  }

  return words.slice(0, 3).map(word => word[0]).join('');
}

// Đọc toàn bộ SKU đã lưu trên GitHub.
async function getExistingSkus() {
  if (skuCache) return skuCache;

  skuCache = (async () => {
    const api =
      `https://api.github.com/repos/${OWNER}/${REPO}` +
      `/git/trees/${BRANCH}?recursive=1`;

    const response = await fetch(api);

    if (!response.ok) {
      throw new Error(
        'Không thể kết nối GitHub. Kiểm tra repository.'
      );
    }

    const data = await response.json();

    if (data.truncated) {
      throw new Error('Danh sách sản phẩm quá lớn.');
    }

    const files = data.tree.filter(file =>
      file.type === 'blob' &&
      file.path.startsWith('content/products/') &&
      file.path.endsWith('.md')
    );

    const contents = await Promise.all(
      files.map(async file => {
        const path = file.path
          .split('/')
          .map(encodeURIComponent)
          .join('/');

        const url =
          `https://raw.githubusercontent.com/${OWNER}/${REPO}/${BRANCH}/${path}`;

        const res = await fetch(url);

        if (!res.ok) {
          throw new Error(`Không đọc được ${file.path}`);
        }

        return res.text();
      })
    );

    return contents.flatMap(content => {
      const match = content.match(
        /^sku:\s*(?:"([^"]*)"|'([^']*)'|([^#\r\n]+))\s*$/m
      );

      if (!match) return [];

      return [(match[1] ?? match[2] ?? match[3]).trim()];
    });
  })().catch(error => {
    skuCache = null;
    throw error;
  });

  return skuCache;
}

// Tìm số thứ tự tiếp theo.
function allocateSKU(title, existing) {
  const prefix = makePrefix(title);

  if (!prefix) {
    throw new Error('Tên sản phẩm không hợp lệ.');
  }

  const pattern = new RegExp(
    `^${prefix}-(\\d+)$`
  );

  let maxNumber = 0;

  [...existing, ...reservedSkus].forEach(sku => {
    const match = sku.match(pattern);

    if (match) {
      maxNumber = Math.max(
        maxNumber,
        Number(match[1])
      );
    }
  });

  const number = String(maxNumber + 1).padStart(3, '0');
  const sku = `${prefix}-${number}`;

  reservedSkus.add(sku);

  return sku;
}

// Lấy React từ Sveltia CMS.
const React = CMS.React;
const h = React.createElement;

const { useEffect, useRef, useState } = React;

// Component hiển thị SKU.
function SKUControl({
  entry,
  value,
  onChange,
  forID,
  classNameWrapper
}) {
  const title = entry.getIn(['data', 'title']) || '';

  const autoGenerate = useRef(!value);
  const requestId = useRef(0);

  const [status, setStatus] = useState(
    value ? 'SKU đã được lưu' : 'Nhập tên để tạo SKU'
  );

  useEffect(() => {
    if (!autoGenerate.current) return;

    const currentRequest = ++requestId.current;
    let cancelled = false;

    if (!title.trim()) {
      onChange('');
      setStatus('Đang chờ tên sản phẩm');
      return;
    }

    onChange('');
    setStatus('Đang tạo mã sản phẩm...');

    const timer = setTimeout(async () => {
      try {
        const existing = await getExistingSkus();

        if (cancelled || currentRequest !== requestId.current) {
          return;
        }

        const sku = allocateSKU(title, existing);

        onChange(sku);
        setStatus('Đã tạo SKU tự động');
      } catch (error) {
        if (cancelled) return;

        setStatus('Lỗi: ' + error.message);
        console.error('SKU Generator:', error);
      }
    }, 700);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [title]);

  return h(
    'div',
    {
      style: {
        display: 'flex',
        flexDirection: 'column',
        gap: '8px'
      }
    },
    h('input', {
      id: forID,
      className: classNameWrapper,
      type: 'text',
      value: value || '',
      readOnly: true,
      placeholder: 'SKU tự động xuất hiện tại đây',
      style: {
        background: '#f3f4f6',
        fontWeight: '600',
        color: '#2563eb',
        cursor: 'not-allowed',
        width: '100%'
      }
    }),
    h(
      'small',
      {
        style: {
          color: '#64748b',
          fontSize: '12px'
        }
      },
      status
    )
  );
}

// Đăng ký Custom Field Type.
CMS.registerFieldType(
  'sku-generator',
  SKUControl
);

console.log(
  'SKU Generator đã được đăng ký thành công!'
);
