// 弹窗页数据与交互逻辑
// 说明：负责从当前标签页读取URL，填写说明/备注/标签，并与后台进行保存/更新消息通信

// 当前编辑的数据（表单状态）
let currentData = {
  url: '',
  description: '',
  remark: '',
  tags: ''
};

// 现有记录信息（如果URL已存在）
let existingRecord = null;

// DOM元素
const elements = {
  editForm: document.getElementById('editForm'),
  confirmDialog: document.getElementById('confirmDialog'),
  loading: document.getElementById('loading'),
  errorMessage: document.getElementById('errorMessage'),
  successMessage: document.getElementById('successMessage'),
  configTip: document.getElementById('configTip'),
  headerConfigBtn: document.getElementById('headerConfigBtn'),

  // 表单元素
  urlInput: document.getElementById('url'),
  descriptionTextarea: document.getElementById('description'),
  remarkTextarea: document.getElementById('remark'),
  tagsInput: document.getElementById('tagsInput'),
  tagsChips: document.getElementById('tagsChips'),

  // 按钮
  saveBtn: document.getElementById('saveBtn'),
  cancelBtn: document.getElementById('cancelBtn'),
  configBtn: document.getElementById('configBtn'),
  confirmUpdateBtn: document.getElementById('confirmUpdateBtn'),
  confirmCancelBtn: document.getElementById('confirmCancelBtn')
};

// 标签列表（chips展示用）
let tagsList = [];

// 初始化（检查配置 → 读取当前标签页URL/标题 → 显示编辑表单）
async function init() {
  try {
    hideAllMessages();
    showLoading();

    // 检查配置
    const hasConfig = await checkConfiguration();

    if (!hasConfig) {
      showConfigTip();
      return;
    }

    // 获取当前活动标签页的 URL 与标题
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (tab && tab.url) {
      currentData.url = tab.url;

      // 尝试从页面标题填充“网站的中文说明”
      if (tab.title) {
        currentData.description = tab.title;
      }

      updateForm();
    }

    hideLoading();
    showEditForm();

  } catch (error) {
    console.error('初始化错误', error);
    showError('初始化失败: ' + error.message);
    hideLoading();
  }
}

// 检查配置
async function checkConfiguration() {
  try {
    const result = await chrome.storage.local.get(['appId', 'appSecret', 'tableUrl']);
    return !!(result.appId && result.appSecret && result.tableUrl);
  } catch (error) {
    console.error('检查配置错误:', error);
    return false;
  }
}

// 更新表单数据
function updateForm() {
  elements.urlInput.value = currentData.url;
  elements.descriptionTextarea.value = currentData.description;
  elements.remarkTextarea.value = currentData.remark;
  tagsList = (currentData.tags || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  renderTags();
}

// 获取表单数据
function getFormData() {
  const tags = tagsList.join(',');
  return {
    url: elements.urlInput.value,
    description: elements.descriptionTextarea.value,
    remark: elements.remarkTextarea.value,
    tags
  };
}

function renderTags() {
  if (!elements.tagsChips) return;
  // 移除已有chip
  elements.tagsChips.querySelectorAll('.chip').forEach(el => el.remove());
  const frag = document.createDocumentFragment();
  tagsList.forEach((t, idx) => {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.textContent = t;
    const remove = document.createElement('span');
    remove.className = 'remove';
    remove.textContent = '×';
    remove.title = '删除标签';
    remove.addEventListener('click', () => {
      tagsList.splice(idx, 1);
      renderTags();
    });
    chip.appendChild(remove);
    frag.appendChild(chip);
  });
  elements.tagsChips.insertBefore(frag, elements.tagsInput);
}

function addTagFromInput() {
  const val = (elements.tagsInput.value || '').trim();
  if (!val) return;
  tagsList.push(val);
  elements.tagsInput.value = '';
  renderTags();
}

// 显示/隐藏函数
function showEditForm() {
  elements.editForm.style.display = 'block';
  elements.confirmDialog.style.display = 'none';
  elements.configTip.style.display = 'none';
}

function showConfirmDialog() {
  elements.editForm.style.display = 'none';
  elements.confirmDialog.style.display = 'flex';
  elements.configTip.style.display = 'none';

  const dm = document.getElementById('dialogMessage');
  if (dm) dm.style.display = 'none';

  // 填充现有记录信息
  if (existingRecord && existingRecord.fields) {
    const fields = existingRecord.fields;

    document.getElementById('existingUrl').textContent =
      (fields['网站地址'] && fields['网站地址'].text) || fields['网站地址'] || '无';
    document.getElementById('existingDescription').textContent =
      fields['网站的中文说明'] || '无';
    document.getElementById('existingRemark').textContent =
      fields['网站的备注'] || '无';
    document.getElementById('existingTags').textContent =
      fields['网站的标签'] || '无';
    document.getElementById('existingTime').textContent =
      fields['创建时间'] ? new Date(fields['创建时间']).toLocaleString() : '无';
  }
}

function showConfigTip() {
  elements.editForm.style.display = 'none';
  elements.confirmDialog.style.display = 'none';
  elements.configTip.style.display = 'block';
  hideLoading();
}

function showLoading() {
  elements.loading.style.display = 'flex';
}

function hideLoading() {
  elements.loading.style.display = 'none';
}

function showError(message) {
  hideAllMessages();
  elements.errorMessage.textContent = message;
  elements.errorMessage.style.display = 'block';
}

function showSuccess(message) {
  hideAllMessages();
  elements.successMessage.textContent = message;
  elements.successMessage.style.display = 'block';
}

function hideAllMessages() {
  elements.errorMessage.style.display = 'none';
  elements.successMessage.style.display = 'none';
}

// 保存URL（调用后台保存流程；如URL已存在则进入确认对话框）
async function saveUrl() {
  try {
    hideAllMessages();
    showLoading();

    // 获取表单数据
    const formData = getFormData();

    // 验证必填字段（网站地址）
    if (!formData.url) {
      showError('网站地址不能为空');
      hideLoading();
      return;
    }

    // 发送保存消息到background script
    const response = await chrome.runtime.sendMessage({
      type: 'SAVE_URL',
      ...formData
    });

    hideLoading();

    if (response.success) {
      if (response.urlExists) {
        // URL已存在，显示确认对话框
        existingRecord = response.existingRecord;
        showConfirmDialog();
      } else {
        // 保存成功
        showSuccess('URL已成功保存到飞书多维表格！');
        // 清空表单
        currentData = { url: formData.url, description: '', remark: '', tags: '' };
        updateForm();

        // 2秒后关闭弹窗
        setTimeout(() => {
          window.close();
        }, 2000);
      }
    } else {
      showError('保存失败: ' + response.error);
    }

  } catch (error) {
    console.error('保存URL错误', error);
    hideLoading();
    showError('保存失败: ' + error.message);
  }
}

// 更新现有记录
async function updateExistingRecord() {
  try {
    hideAllMessages();
    showLoading();

    // 获取表单数据
    const formData = getFormData();

    // 发送更新消息到 background script（使用后端返回的 recordId）
    const response = await chrome.runtime.sendMessage({
      type: 'UPDATE_URL',
      recordId: existingRecord?.recordId || existingRecord?.record_id,
      ...formData
    });

    hideLoading();

    if (response && response.success) {
      const dm = document.getElementById('dialogMessage');
      if (dm) {
        dm.textContent = '已成功保存到飞书多维表格！';
        dm.className = 'dialog-message success';
        dm.style.display = 'block';
      } else {
        showSuccess('已成功保存到飞书多维表格！');
      }
      // 清空表单
      currentData = { url: formData.url, description: '', remark: '', tags: '' };
      updateForm();

      setTimeout(() => {
        window.close();
      }, 1500);
    } else {
      const errMsg = response && response.error ? response.error : '未知错误';
      const dm = document.getElementById('dialogMessage');
      if (dm) {
        dm.textContent = '更新失败: ' + errMsg;
        dm.className = 'dialog-message error';
        dm.style.display = 'block';
      } else {
        showError('更新失败: ' + errMsg);
      }
    }

  } catch (error) {
    console.error('更新记录错误', error);
    hideLoading();
    showError('更新失败: ' + error.message);
  }
}

// 打开配置页面
function openOptionsPage() {
  chrome.runtime.openOptionsPage();
}

// 事件监听器
elements.saveBtn.addEventListener('click', saveUrl);
elements.cancelBtn.addEventListener('click', () => window.close());
elements.configBtn.addEventListener('click', openOptionsPage);
elements.headerConfigBtn && elements.headerConfigBtn.addEventListener('click', openOptionsPage);
elements.confirmUpdateBtn.addEventListener('click', updateExistingRecord);
elements.confirmCancelBtn.addEventListener('click', showEditForm);

// 标签输入：回车创建chip
elements.tagsInput && elements.tagsInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    addTagFromInput();
  }
});

// 表单快捷键支持
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key === 's') {
    e.preventDefault();
    if (elements.confirmDialog.style.display === 'flex') {
      updateExistingRecord();
    } else {
      saveUrl();
    }
  }

  if (e.key === 'Escape') {
    if (elements.confirmDialog.style.display === 'flex') {
      showEditForm();
    } else {
      window.close();
    }
  }
});

// 页面加载完成后初始化
document.addEventListener('DOMContentLoaded', init);
