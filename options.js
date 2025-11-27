// DOM元素
const elements = {
  appId: document.getElementById('appId'),
  appSecret: document.getElementById('appSecret'),
  tableUrl: document.getElementById('tableUrl'),
  saveConfig: document.getElementById('saveConfig'),
  testConnection: document.getElementById('testConnection'),
  statusMessage: document.getElementById('statusMessage')
};

// 初始化（加载已保存的配置，并进行基础校验）
document.addEventListener('DOMContentLoaded', async () => {
  try {
    // 加载已保存的配置
    await loadConfiguration();
  } catch (error) {
    console.error('初始化错误', error);
    showStatus('初始化失败: ' + error.message, 'error');
  }
});

// 加载配置
async function loadConfiguration() {
  try {
    const result = await chrome.storage.local.get(['appId', 'appSecret', 'tableUrl']);

    if (result.appId) {
      elements.appId.value = result.appId;
    }

    if (result.appSecret) {
      elements.appSecret.value = result.appSecret;
    }

    if (result.tableUrl) {
      elements.tableUrl.value = result.tableUrl;
    }

  } catch (error) {
    console.error('加载配置错误:', error);
    throw error;
  }
}

// 保存配置（校验输入并写入Chrome本地存储）
async function saveConfiguration() {
  try {
    // 验证输入
    const appId = elements.appId.value.trim();
    const appSecret = elements.appSecret.value.trim();
    const tableUrl = elements.tableUrl.value.trim();

    if (!appId) {
      showStatus('请输入App ID', 'error');
      return;
    }

    if (!appSecret) {
      showStatus('请输入App Secret', 'error');
      return;
    }

    if (!tableUrl) {
      showStatus('请输入表格URL', 'error');
      return;
    }

    // 验证URL格式
    try {
      new URL(tableUrl);
    } catch {
      showStatus('请输入有效的表格URL', 'error');
      return;
    }

    // 保存配置到本地存储
    await chrome.storage.local.set({
      appId,
      appSecret,
      tableUrl
    });

    showStatus('配置保存成功！', 'success');

  } catch (error) {
    console.error('保存配置错误:', error);
    showStatus('保存配置失败: ' + error.message, 'error');
  }
}

// 测试连接（获取令牌→访问表格→校验字段）
async function testConnection() {
  try {
    showStatus('正在测试连接...', 'loading');

    // 获取配置
    const result = await chrome.storage.local.get(['appId', 'appSecret', 'tableUrl']);

    if (!result.appId || !result.appSecret || !result.tableUrl) {
      showStatus('请先填写完整的配置信息', 'error');
      return;
    }

    // 测试获取访问令牌
    const tokenTest = await testGetAccessToken(result.appId, result.appSecret);
    if (!tokenTest.success) {
      showStatus('获取访问令牌失败: ' + tokenTest.error, 'error');
      return;
    }

    // 测试访问表格
    const tableTest = await testAccessTable(result.appId, result.appSecret, result.tableUrl);
    if (!tableTest.success) {
      showStatus('访问表格失败: ' + tableTest.error, 'error');
      return;
    }

    showStatus('连接测试成功！配置正确', 'success');

  } catch (error) {
    console.error('测试连接错误:', error);
    showStatus('测试连接失败: ' + error.message, 'error');
  }
}

// 测试获取访问令牌（tenant_access_token）
async function testGetAccessToken(appId, appSecret) {
  try {
    const response = await fetch('https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal', {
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

    if (data.code === 0) {
      // 正确字段为 tenant_access_token（内部租户令牌）
      return { success: true, token: data.tenant_access_token };
    } else {
      return { success: false, error: data.msg };
    }

  } catch (error) {
    return { success: false, error: error.message };
  }
}

// 测试访问表格（若URL未包含table参数，则默认使用第一个表格）
async function testAccessTable(appId, appSecret, tableUrl) {
  try {
    // 获取访问令牌
    const tokenTest = await testGetAccessToken(appId, appSecret);
    if (!tokenTest.success) {
      return { success: false, error: '无法获取访问令牌' };
    }

    const accessToken = tokenTest.token;

    // 解析表格URL
    let appToken, tableId, viewId;
    try {
      const url = new URL(tableUrl);
      const pathname = url.pathname;
      const pathParts = pathname.split('/');
      const baseIndex = pathParts.indexOf('base');
      appToken = baseIndex !== -1 && pathParts[baseIndex + 1] ?
        pathParts[baseIndex + 1].split('?')[0] : null;

      const searchParams = new URLSearchParams(url.search);
      tableId = searchParams.get('table');
      viewId = searchParams.get('view');

      if (!appToken) {
        return { success: false, error: '无法从URL中解析出appToken' };
      }

    } catch (error) {
      return { success: false, error: 'URL解析失败: ' + error.message };
    }

    // 获取表格列表（如果没有指定tableId）
    let finalTableId = tableId;
    if (!finalTableId) {
      const tablesResponse = await fetch(
        `https://open.feishu.cn/open-apis/bitable/v1/apps/${appToken}/tables`,
        {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
          }
        }
      );

      const tablesData = await tablesResponse.json();

      if (tablesData.code === 0) {
        const tables = tablesData.data.items || [];
        if (tables.length === 0) {
          return { success: false, error: '没有找到可用的表格' };
        }
        finalTableId = tables[0].table_id;
      } else {
        return { success: false, error: '获取表格列表失败: ' + tablesData.msg };
      }
    }

    // 测试获取字段信息
    let fieldsUrl = `https://open.feishu.cn/open-apis/bitable/v1/apps/${appToken}/tables/${finalTableId}/fields`;
    if (viewId) {
      fieldsUrl += `?view_id=${viewId}`;
    }

    const fieldsResponse = await fetch(fieldsUrl, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      }
    });

    const fieldsData = await fieldsResponse.json();

    if (fieldsData.code === 0) {
      return {
        success: true,
        tableInfo: {
          appToken,
          tableId: finalTableId,
          viewId,
          fieldCount: fieldsData.data.items?.length || 0
        }
      };
    } else {
      return { success: false, error: '获取字段信息失败: ' + fieldsData.msg };
    }

  } catch (error) {
    return { success: false, error: error.message };
  }
}

// 显示状态消息
function showStatus(message, type) {
  if (!elements.statusMessage) return;

  elements.statusMessage.textContent = message;
  elements.statusMessage.className = `status-message ${type}`;
  elements.statusMessage.style.display = 'block';

  // 3秒后隐藏成功消息
  if (type === 'success') {
    setTimeout(() => {
      elements.statusMessage.style.display = 'none';
    }, 3000);
  }
}

// 事件监听器
elements.saveConfig.addEventListener('click', saveConfiguration);
elements.testConnection.addEventListener('click', testConnection);

// 快捷键支持
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key === 's') {
    e.preventDefault();
    saveConfiguration();
  }

  if (e.ctrlKey && e.key === 't') {
    e.preventDefault();
    testConnection();
  }
});

// 表单验证
elements.tableUrl.addEventListener('blur', () => {
  const url = elements.tableUrl.value.trim();
  if (url && !url.startsWith('https://')) {
    elements.tableUrl.value = 'https://' + url;
  }
});

elements.appId.addEventListener('input', (e) => {
  // 只允许字母数字和下划线
  e.target.value = e.target.value.replace(/[^a-zA-Z0-9_]/g, '');
});
