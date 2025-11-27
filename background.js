// 飞书多维表格API配置（基础URL）
// 说明：所有飞书开放接口均以该基础URL为前缀
const FEISHU_API_BASE = 'https://open.feishu.cn/open-apis';

// 解析飞书表格URL，提取 appToken / tableId / viewId
// 参数：tableUrl 为飞书多维表格的完整URL
// 返回：{ appToken, tableId, viewId }
function parseTableUrl(tableUrl) {
  console.info('解析表格URL');

  try {
    const url = new URL(tableUrl);
    const pathname = url.pathname;

    // 从路径中提取 appToken
    const pathParts = pathname.split('/');
    const baseIndex = pathParts.indexOf('base');
    const appToken = baseIndex !== -1 && pathParts[baseIndex + 1] ?
      pathParts[baseIndex + 1].split('?')[0] : null;

    // 从查询参数中提取 tableId 与 viewId
    const searchParams = new URLSearchParams(url.search);
    const tableId = searchParams.get('table');
    const viewId = searchParams.get('view');

    console.info('URL解析结果', { appToken, tableId, viewId });

    if (!appToken) {
      throw new Error('无法从URL中解析出appToken');
    }

    return { appToken, tableId, viewId };
  } catch (error) {
    console.error('URL解析错误', error);
    throw new Error('无效的飞书表格URL格式');
  }
}

// 获取飞书租户访问令牌（tenant_access_token）
// 注意：不要输出 appSecret 或令牌内容到日志，避免泄露敏感信息
async function getAccessToken(appId, appSecret) {
  console.info('获取访问令牌，App ID校验');

  try {
    const response = await fetch(`${FEISHU_API_BASE}/auth/v3/tenant_access_token/internal`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        app_id: appId,
        app_secret: appSecret
      })
    });

    const data = await response.json();
    console.info('令牌请求完成');

    if (data.code === 0) {
      // 正确字段为 tenant_access_token（内部租户令牌）
      return data.tenant_access_token;
    } else {
      throw new Error(`获取访问令牌失败: ${data.msg}`);
    }
  } catch (error) {
    console.error('获取访问令牌错误', error);
    throw error;
  }
}

// 获取表格列表（用于当 URL 中未指定 tableId 时）
async function getTableList(accessToken, appToken) {
  console.info('获取表格列表');

  try {
    const response = await fetch(
      `${FEISHU_API_BASE}/bitable/v1/apps/${appToken}/tables`,
      {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        }
      }
    );

    const data = await response.json();
    console.info('表格列表响应已返回');

    if (data.code === 0) {
      return data.data.items || [];
    } else {
      throw new Error(`获取表格列表失败: ${data.msg}`);
    }
  } catch (error) {
    console.error('获取表格列表错误', error);
    throw error;
  }
}

// 获取表格字段信息（可选，用于校验字段与视图）
async function getTableFields(accessToken, appToken, tableId, viewId) {
  console.info('获取表格字段信息', { tableId, viewId });

  try {
    let url = `${FEISHU_API_BASE}/bitable/v1/apps/${appToken}/tables/${tableId}/fields`;
    if (viewId) {
      url += `?view_id=${viewId}`;
    }

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      }
    });

    const data = await response.json();
    console.info('字段信息响应已返回');

    if (data.code === 0) {
      return data.data.items || [];
    } else {
      throw new Error(`获取字段信息失败: ${data.msg}`);
    }
  } catch (error) {
    console.error('获取字段信息错误', error);
    throw error;
  }
}

// 添加记录到表格
// 参数：recordData 字段映射对象，需与多维表格字段名称完全一致
async function addRecord(accessToken, appToken, tableId, recordData) {
  console.info('添加记录到表格', { tableId });

  try {
    const response = await fetch(
      `${FEISHU_API_BASE}/bitable/v1/apps/${appToken}/tables/${tableId}/records`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          fields: recordData
        })
      }
    );

    const data = await response.json();
    console.info('添加记录响应已返回');

    if (data.code === 0) {
      return data.data.record;
    } else {
      const err = new Error(`添加记录失败: ${data.msg}`);
      err.code = data.code;
      throw err;
    }
  } catch (error) {
    console.error('添加记录错误', error);
    throw error;
  }
}

// 检查URL是否已存在（以“网站地址”为唯一键）
// 说明：为避免服务端过滤格式错误，采用拉取记录后在本地比对的方式
//       支持字段返回为字符串、对象或数组的情况
async function checkUrlExists(accessToken, appToken, tableId, targetUrl, viewId) {
  console.info('检查URL是否存在');

  try {
    let listUrl = `${FEISHU_API_BASE}/bitable/v1/apps/${appToken}/tables/${tableId}/records`;
    const params = new URLSearchParams();
    // 优先限定视图，保证字段名称一致
    if (viewId) params.set('view_id', viewId);
    // 拉取更大页面大小，减少分页概率
    params.set('page_size', '500');
    const qs = params.toString();
    if (qs) listUrl += `?${qs}`;

    const response = await fetch(listUrl, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      }
    });

    const data = await response.json();
    console.info('URL检查响应已返回');

    if (data.code === 0) {
      const records = data.data.items || [];
      for (const rec of records) {
        const fieldVal = rec.fields?.['网站地址'];
        // 情况1：值为字符串
        if (typeof fieldVal === 'string' && fieldVal === targetUrl) {
          return { exists: true, record: rec };
        }
        // 情况2：值为对象（超链接格式 { text, link }）
        if (fieldVal && typeof fieldVal === 'object' && !Array.isArray(fieldVal)) {
          if (fieldVal.link === targetUrl || fieldVal.text === targetUrl) {
            return { exists: true, record: rec };
          }
        }
        // 情况3：值为数组（多值超链接的容错处理）
        if (Array.isArray(fieldVal)) {
          const hit = fieldVal.some(v => {
            if (typeof v === 'string') return v === targetUrl;
            if (v && typeof v === 'object') return v.link === targetUrl || v.text === targetUrl;
            return false;
          });
          if (hit) return { exists: true, record: rec };
        }
      }
      return { exists: false };
    } else {
      throw new Error(`检查URL失败: ${data.msg}`);
    }
  } catch (error) {
    console.error('检查URL错误', error);
    throw error;
  }
}

// 更新记录（覆盖现有记录）
async function updateRecord(accessToken, appToken, tableId, recordId, recordData) {
  console.info('更新记录', { recordId });

  try {
    const response = await fetch(
      `${FEISHU_API_BASE}/bitable/v1/apps/${appToken}/tables/${tableId}/records/${recordId}`,
      {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          fields: recordData
        })
      }
    );

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    // 成功状态直接返回（不强制要求JSON）
    if (response.ok) {
      if (contentType.includes('application/json')) {
        try {
          const data = await response.json();
          console.info('更新记录响应已返回');
          if (data.code === 0) {
            return data.data.record;
          }
          const err = new Error(`更新记录失败: ${data.msg}`);
          err.code = data.code;
          throw err;
        } catch (_) {
          // JSON解析失败但状态成功，视为更新成功
          console.info('更新记录响应解析失败但状态成功，视为更新成功');
          return { record_id: recordId, fields: recordData };
        }
      } else {
        console.info('更新记录响应为非JSON或无内容，视为成功');
        return { record_id: recordId, fields: recordData };
      }
    }

    // 非成功状态，尽量读取文本作为错误信息
    let errText = '';
    try {
      errText = await response.text();
    } catch (_) {
      errText = `HTTP ${response.status}`;
    }
    const err = new Error(`更新记录失败: ${errText}`);
    err.code = response.status;
    throw err;
  } catch (error) {
    console.error('更新记录错误', error);
    throw error;
  }
}

// 处理保存URL消息
// 流程：解析URL → 获取令牌 → 补全tableId → 唯一性检查 → 添加记录
async function handleSaveUrl(message, sendResponse) {
  console.info('处理保存URL消息');

  try {
    // 从存储中获取配置
    const result = await chrome.storage.local.get(['appId', 'appSecret', 'tableUrl']);

    if (!result.appId || !result.appSecret || !result.tableUrl) {
      throw new Error('请先配置飞书应用信息');
    }

    // 解析表格URL，提取 appToken / tableId / viewId
    const { appToken, tableId, viewId } = parseTableUrl(result.tableUrl);

    // 获取访问令牌（先拿到令牌，再访问表格列表）
    const accessToken = await getAccessToken(result.appId, result.appSecret);

    // 如果没有指定 tableId，则获取第一个表格作为默认表格
    let finalTableId = tableId;
    if (!finalTableId) {
      const tables = await getTableList(accessToken, appToken);
      if (tables.length === 0) {
        throw new Error('没有找到可用的表格');
      }
      finalTableId = tables[0].table_id;
      console.info('使用第一个表格作为默认', { tableId: finalTableId });
    }

    // 检查URL是否已存在（传入 viewId 以保证字段一致）
    const urlCheck = await checkUrlExists(accessToken, appToken, finalTableId, message.url, viewId);

    if (urlCheck.exists) {
      // URL已存在，返回现有记录信息
      sendResponse({
        success: true,
        urlExists: true,
        existingRecord: {
          recordId: urlCheck.record.record_id,
          fields: urlCheck.record.fields
        }
      });
      return true;
    }

    // 准备记录数据
    const recordData = {
      "网站地址": {
        "link": message.url,
        "text": message.url
      },
      "网站的中文说明": message.description || '',
      "网站的备注": message.remark || '',
      "网站的标签": message.tags || '',
      "创建时间": new Date().toISOString()
    };

    console.info('记录数据已准备');

  // 添加记录（优先按超链接格式；若服务端提示文本字段转换失败则回退为纯文本）
  let record;
  try {
    record = await addRecord(accessToken, appToken, finalTableId, recordData);
  } catch (err) {
    if (err && err.code === 1254060) {
      console.warn('超链接字段不兼容，回退为文本');
      const fallbackRecordData = {
        ...recordData,
        "网站地址": message.url
      };
      record = await addRecord(accessToken, appToken, finalTableId, fallbackRecordData);
    } else {
      throw err;
    }
  }


    sendResponse({
      success: true,
      urlExists: false,
      record: record
    });

  } catch (error) {
    console.error('保存URL失败', error);
    sendResponse({
      success: false,
      error: error.message
    });
  }

  return true;
}

// 处理更新URL消息（覆盖更新）
async function handleUpdateUrl(message, sendResponse) {
  console.info('处理更新URL消息');

  try {
    // 从存储中获取配置
    const result = await chrome.storage.local.get(['appId', 'appSecret', 'tableUrl']);

    if (!result.appId || !result.appSecret || !result.tableUrl) {
      throw new Error('请先配置飞书应用信息');
    }

    // 解析表格URL，提取 appToken / tableId / viewId
    const { appToken, tableId, viewId } = parseTableUrl(result.tableUrl);

    // 获取访问令牌
    const accessToken = await getAccessToken(result.appId, result.appSecret);

    // 如果没有指定 tableId，获取第一个表格
    let finalTableId = tableId;
    if (!finalTableId) {
      const tables = await getTableList(accessToken, appToken);
      if (tables.length === 0) {
        throw new Error('没有找到可用的表格');
      }
      finalTableId = tables[0].table_id;
    }

    // 准备更新数据（标签支持清空：空则写入 null）
    const normalizedTags = String(message.tags || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .join(',');

    const recordData = {
      "网站地址": {
        "link": message.url,
        "text": message.url
      },
      "网站的中文说明": message.description || '',
      "网站的备注": message.remark || '',
      // 当标签为空时使用空字符串清空（兼容文本/单选）；非空按逗号拼接
      "网站的标签": normalizedTags || ''
    };

    console.info('更新记录数据已准备');

    // 更新记录（同保存流程，若文本转换失败则回退为纯文本URL）
    let record;
  try {
    record = await updateRecord(accessToken, appToken, finalTableId, message.recordId, recordData);
  } catch (err) {
    if (err && err.code === 1254060) {
      console.warn('超链接字段不兼容，回退为文本');
      const fallbackRecordData = {
        ...recordData,
        "网站地址": message.url
      };
      record = await updateRecord(accessToken, appToken, finalTableId, message.recordId, fallbackRecordData);
    } else {
      throw err;
    }
  }


    sendResponse({
      success: true,
      record: record
    });

  } catch (error) {
    console.error('更新URL失败', error);
    sendResponse({
      success: false,
      error: error.message
    });
  }

  return true;
}

// 消息监听（与前端弹窗交互）
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.info('收到消息');

  switch (message.type) {
    case 'SAVE_URL':
      handleSaveUrl(message, sendResponse);
      return true; // 保持消息通道开放以进行异步响应

    case 'UPDATE_URL':
      handleUpdateUrl(message, sendResponse);
      return true;

    default:
      console.warn('未知消息类型', message.type);
      sendResponse({ success: false, error: '未知消息类型' });
      return false;
  }
});

// 扩展安装时的处理
// 扩展安装事件（仅提示，不输出敏感信息）
chrome.runtime.onInstalled.addListener(() => {
  console.info('飞书URL保存扩展已安装');
  setUrlIcon();
});

chrome.runtime.onStartup?.addListener(() => {
  setUrlIcon();
});

// 设置扩展图标：蓝色圆角方块 + URL 字母 + 渐变
async function setUrlIcon() {
  try {
    const sizes = [16, 32, 48, 128];
    const imageDataMap = {};
    for (const size of sizes) {
      imageDataMap[size] = await generateUrlIcon(size);
    }
    await chrome.action.setIcon({ imageData: imageDataMap });
    console.info('扩展图标已设置为URL样式');
  } catch (e) {
    console.warn('设置图标失败', e);
  }
}

async function generateUrlIcon(size) {
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const r = Math.max(3, Math.round(size * 0.18));

  // 背景透明
  ctx.clearRect(0, 0, size, size);

  // 渐变背景（蓝色）
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#4f86ff');
  grad.addColorStop(1, '#7aa2ff');

  // 画圆角方块
  roundRect(ctx, 1, 1, size - 2, size - 2, r);
  ctx.fillStyle = grad;
  ctx.fill();

  // 外边框
  ctx.strokeStyle = '#365fcc';
  ctx.lineWidth = Math.max(2, Math.round(size * 0.06));
  ctx.stroke();

  // 内发光高光
  ctx.save();
  ctx.globalAlpha = 0.25;
  roundRect(ctx, Math.round(size * 0.08), Math.round(size * 0.08), size - Math.round(size * 0.16), size - Math.round(size * 0.16), Math.round(r * 0.8));
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1, Math.round(size * 0.03));
  ctx.stroke();
  ctx.restore();

  // URL 文本
  ctx.fillStyle = '#ffffff';
  ctx.font = `${Math.round(size * 0.42)}px system-ui, -apple-system, Segoe UI, Roboto, Arial`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.25)';
  ctx.shadowBlur = Math.round(size * 0.06);
  ctx.fillText('URL', size / 2, size / 2 + Math.round(size * 0.02));

  const imageBitmap = await createImageBitmap(canvas);
  const tmpCanvas = new OffscreenCanvas(size, size);
  const tmpCtx = tmpCanvas.getContext('2d');
  tmpCtx.drawImage(imageBitmap, 0, 0);
  return tmpCtx.getImageData(0, 0, size, size);
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, Math.min(w, h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
