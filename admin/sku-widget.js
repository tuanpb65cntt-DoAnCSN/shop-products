
const OWNER = 'tuanpb65cntt-DoAnCSN';
const REPO = 'shop-products';
const BRANCH = 'main';

// Cache danh sách SKU trong phiên CMS hiện tại.
let skuCache = null;

// Chuyển tên sản phẩm thành tiền tố SKU.
function makePrefix(title) {
  const clean = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();

  // iPhone 17 -> IP17
  const iphone = clean.match(/^IPHONE\s*(\d+)/);
  if (iphone) return `IP${iphone[1]}`;

  // Samsung Galaxy S25 -> SGS25
  const samsung = clean.match(
    /^SAMSUNG\s+GALAXY\s+([A-Z]?\d+)/
  );
  if (samsung) return `SG${samsung[1]}`;

  // Quy tắc dự phòng cho các hãng khác.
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

// Đọc SKU đã lưu trong GitHub.
async function getExistingSkus() {
  if (skuCache) return skuCache;

  skuCache = (async () => {
    const api =
      `https://api.github.com/repos/${OWNER}/${REPO}` +
      `/git/trees/${BRANCH}?recursive=1`;

    const response = await fetch(api);

    if (!response.ok) {
      throw new Error(
        'Không thể đọc danh sách sản phẩm từ GitHub.'
      );
    }

    const data = await response.json();

    if (data.truncated) {
      throw new Error('Danh sách file GitHub quá lớn.');
    }

    const files = data.tree.filter(file =>
      file.type === 'blob' &&
      file.path.startsWith('content/products/') &&
      file.path.endsWith('.md')
    );

    const results = await Promise.all(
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

    return results.flatMap(content => {
      const match = content.match(
        /^sku:\s*["']?([^"'#\r\n]+)["']?\s*$/m
      );

      return match ? [match[1].trim()] : [];
    });
  })().catch(error => {
    skuCache = null;
    throw error;
  });

  return skuCache;
}

// Tạo số thứ tự tiếp theo.
async function generateSKU(title) {
  const prefix = makePrefix(title);

  if (!prefix) {
    throw new Error('Không xác định được mã sản phẩm.');
  }

  const existing = await getExistingSkus();

  const pattern = new RegExp(
    `^${prefix}-(\\d+)$`
  );

  let maxNumber = 0;

  existing.forEach(sku => {
    const match = sku.match(pattern);

    if (match) {
      maxNumber = Math.max(
        maxNumber,
        Number(match[1])
      );
    }
  });

  const nextNumber = String(maxNumber + 1).padStart(3, '0');
  const newSKU = `${prefix}-${nextNumber}`;

  // Giữ số vừa cấp trong phiên hiện tại,
  // tránh cấp trùng khi thêm nhiều sản phẩm liên tiếp.
  skuCache = Promise.resolve([...existing, newSKU]);

  return newSKU;
}

// Custom Field hiển thị SKU trong biểu mẫu.
const { useEffect, useRef, useState } = CMS.React;

const SKUControl = ({
  entry,
  value,
  onChange,
  forID,
  classNameWrapper
}) => {
  const title = entry.getIn(['data', 'title']) || '';

  // Chỉ tự sinh cho sản phẩm mới hoặc bản ghi chưa có SKU.
  const autoGenerate = useRef(!value);
  const requestId = useRef(0);

  const [status, setStatus] = useState(
    value ? 'SKU đã được lưu' : 'Đang chờ tên sản phẩm'
  );

  useEffect(() => {
    if (!autoGenerate.current) return;

    const currentRequest = ++requestId.current;
    let cancelled = false;

    if (!title.trim()) {
      onChange('');
      setStatus('Nhập tên sản phẩm để tạo SKU');
      return;
    }

    onChange('');
    setStatus('Đang tạo mã sản phẩm...');

    // Chờ người dùng ngừng nhập rồi mới gọi GitHub API.
    const timer = setTimeout(async () => {
      try {
        const sku = await generateSKU(title);

        if (cancelled || currentRequest !== requestId.current) {
          return;
        }

        onChange(sku);
        setStatus('SKU đã được tạo tự động');
      } catch (error) {
        if (cancelled) return;

        setStatus('Lỗi: ' + error.message);
        console.error(error);
      }
    }, 700);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [title]);

  return html`
    <div style="display: flex; flex-direction: column; gap: 7px;">
      <input
        id=${forID}
        class=${classNameWrapper}
        type="text"
        value=${value || ''}
        readOnly
        placeholder="SKU sẽ tự động xuất hiện"
        style="
          background: #f3f4f6;
          font-weight: 600;
          color: #2563eb;
          cursor: not-allowed;
        "
      />
      <small style="color: #64748b;">
        ${status}
      </small>
    </div>
  `;
};

// Đăng ký trường tùy chỉnh với Sveltia CMS.
CMS.registerFieldType('sku-generator', SKUControl);

console.log('SKU Generator đã được đăng ký thành công.');
