const express = require('express');
const path = require('path');
const fs = require('fs');

const dataDir = path.join(__dirname, '../data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const indicatorRoutes = require('./routes/indicators');
const surveyRoutes = require('./routes/survey');
const indexRoutes = require('./routes/index');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

app.use((req, res, next) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  next();
});

app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    message: '物流业景气指数计算系统运行正常',
    timestamp: new Date().toISOString()
  });
});

app.use('/api/indicators', indicatorRoutes);
app.use('/api/survey', surveyRoutes);
app.use('/api/index', indexRoutes);

app.get('/api', (req, res) => {
  res.json({
    success: true,
    message: '物流业景气指数计算系统 API',
    endpoints: {
      indicators: 'GET /api/indicators - 获取分项指标档案',
      survey: {
        'POST /api/survey/:yearMonth': '录入月度调查数据',
        'GET /api/survey/:yearMonth': '查询月度数据及计算结果',
        'DELETE /api/survey/:yearMonth': '删除月度数据'
      },
      index: {
        'GET /api/index/history': '历史指数走势',
        'GET /api/index/compare?month1=&month2=': '两月对比',
        'GET /api/index/statistics': '统计分析',
        'GET /api/index/months': '获取所有月份列表'
      }
    }
  });
});

app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: '接口不存在'
  });
});

app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({
    success: false,
    error: '服务器内部错误'
  });
});

app.listen(PORT, () => {
  console.log('========================================');
  console.log('  物流业景气指数计算系统');
  console.log('  服务已启动');
  console.log(`  端口: ${PORT}`);
  console.log(`  地址: http://localhost:${PORT}`);
  console.log('========================================');
  console.log('');
  console.log('API 接口:');
  console.log('  GET  /api/health              - 健康检查');
  console.log('  GET  /api/indicators          - 分项指标档案');
  console.log('  POST /api/survey/:yearMonth   - 录入月度调查数据');
  console.log('  GET  /api/survey/:yearMonth   - 查询月度数据及计算结果');
  console.log('  GET  /api/index/history       - 历史指数走势');
  console.log('  GET  /api/index/compare       - 两月对比');
  console.log('  GET  /api/index/statistics    - 统计分析');
  console.log('');
});
