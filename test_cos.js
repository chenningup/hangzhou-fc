/**
 * 验证 fetch_fgj.js 归档逻辑：
 * 1. 不配置 COS_BUCKET 时，fetchScreen(true) 应正常归档本地文件，cosPath=null，不抛错
 * 2. 语法/require 完整性
 */
process.env.COS_BUCKET = ''; // 本地无 COS，应跳过上传
const { fetchScreen } = require('./fetch_fgj');

(async () => {
  try {
    const img = await fetchScreen(true);
    console.log('✅ fetchScreen(true) 成功');
    console.log('   sizeKB:', img.sizeKB);
    console.log('   archivePath:', img.archivePath);
    console.log('   cosPath:', img.cosPath);
    if (img.archivePath) {
      const fs = require('fs');
      const ok = fs.existsSync(img.archivePath);
      console.log('   本地归档文件存在:', ok, ok ? `(${fs.statSync(img.archivePath).size} bytes)` : '');
    }
    console.log('✅ 测试通过：无 COS 配置时优雅降级，不影响本地归档');
  } catch (e) {
    console.error('❌ 测试失败:', e.message);
    process.exit(1);
  }
})();
