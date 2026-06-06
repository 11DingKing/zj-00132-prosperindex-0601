const express = require("express");
const path = require("path");
const fs = require("fs");

const dataDir = path.join(__dirname, "../data");
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const indicatorRoutes = require("./routes/indicators");
const surveyRoutes = require("./routes/survey");
const indexRoutes = require("./routes/index");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

app.use((req, res, next) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  next();
});

app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "物流业景气指数计算系统运行正常",
    timestamp: new Date().toISOString(),
  });
});

app.use("/api/indicators", indicatorRoutes);
app.use("/api/survey", surveyRoutes);
app.use("/api/index", indexRoutes);

app.get("/api", (req, res) => {
  res.json({
    success: true,
    message: "物流业景气指数计算系统 API",
    endpoints: {
      indicators: {
        "GET /api/indicators":
          "获取分项指标档案（支持?region=参数查看区域数据可用性）",
        "GET /api/indicators/:code/history":
          "获取单个指标历史走势（支持?region=&startMonth=&endMonth=）",
        "PUT /api/indicators/weights":
          "更新分项指标权重（权重和必须为100%，更新后所有历史月份自动重算）",
        "POST /api/indicators/weights/validate": "校验分项指标权重配置是否合规",
      },
      survey: {
        "GET /api/survey/regions": "获取区域列表",
        "POST /api/survey/:yearMonth":
          "录入月度调查数据（支持?region=参数，默认national）",
        "GET /api/survey/:yearMonth":
          "查询月度数据及计算结果（支持?region=参数）",
        "DELETE /api/survey/:yearMonth": "删除月度数据（支持?region=参数）",
        "POST /api/survey/:yearMonth/weights":
          "保存区域业务总量权重（?applyToAllHistory=true 同步所有历史月份）",
        "POST /api/survey/:yearMonth/weights/validate":
          "校验区域权重配置是否合规",
        "GET /api/survey/:yearMonth/weights": "获取区域业务总量权重",
      },
      index: {
        "GET /api/index/history":
          "历史指数走势（支持?region=&startMonth=&endMonth=）",
        "GET /api/index/compare?month1=&month2=":
          "两月对比（支持?region=参数）",
        "GET /api/index/statistics":
          "统计分析（支持?region=&startMonth=&endMonth=）",
        "GET /api/index/regional-comparison": "各区域景气对比（支持?month=）",
        "GET /api/index/expansion-ranking":
          "区域扩张面排名（支持?startMonth=&endMonth=）",
        "GET /api/index/months": "获取所有月份列表（支持?region=参数）",
      },
    },
    regions: {
      national: "全国（综合口径）",
      east: "东部",
      central: "中部",
      west: "西部",
    },
    calculation: {
      区域指数: "各区域独立按相同折算规则计算分区域景气指数",
      全国加权:
        "按区域业务总量占比（东部55%、中部30%、西部15%）加权汇总成全国指数",
      双向校验: "直接录入的全国值与区域加权汇总值互相校验",
    },
  });
});

app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: "接口不存在",
  });
});

app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({
    success: false,
    error: "服务器内部错误",
  });
});

app.listen(PORT, () => {
  console.log("========================================");
  console.log("  物流业景气指数计算系统");
  console.log("  服务已启动");
  console.log(`  端口: ${PORT}`);
  console.log(`  地址: http://localhost:${PORT}`);
  console.log("========================================");
  console.log("");
  console.log("区域维度:");
  console.log("  national - 全国（综合口径）");
  console.log("  east     - 东部");
  console.log("  central  - 中部");
  console.log("  west     - 西部");
  console.log("");
  console.log("API 接口:");
  console.log("  GET  /api/health                          - 健康检查");
  console.log("  GET  /api/indicators                      - 分项指标档案");
  console.log("  GET  /api/indicators/:code/history        - 单指标历史走势");
  console.log(
    "  PUT  /api/indicators/weights              - 更新分项权重(权重和必须100%)",
  );
  console.log("  POST /api/indicators/weights/validate     - 校验分项权重配置");
  console.log("  GET  /api/survey/regions                  - 区域列表");
  console.log(
    "  POST /api/survey/:yearMonth               - 录入月度调查数据(?region=)",
  );
  console.log(
    "  GET  /api/survey/:yearMonth               - 查询月度数据(?region=)",
  );
  console.log(
    "  POST /api/survey/:yearMonth/weights       - 保存区域权重(?applyToAllHistory=true)",
  );
  console.log(
    "  POST /api/survey/:yearMonth/weights/validate - 校验区域权重配置",
  );
  console.log("  GET  /api/survey/:yearMonth/weights       - 获取区域权重");
  console.log(
    "  GET  /api/index/history              - 历史指数走势(?region=)",
  );
  console.log("  GET  /api/index/compare              - 两月对比(?region=)");
  console.log("  GET  /api/index/statistics           - 统计分析(?region=)");
  console.log("  GET  /api/index/regional-comparison  - 各区域景气对比");
  console.log("  GET  /api/index/expansion-ranking    - 区域扩张面排名");
  console.log("  GET  /api/index/months               - 月份列表(?region=)");
  console.log("");
  console.log("计算规则:");
  console.log("  1. 各区域独立按相同折算规则计算分区域景气指数");
  console.log(
    "  2. 按区域业务总量占比（东部55%、中部30%、西部15%）加权汇总成全国指数",
  );
  console.log("  3. 直接录入的全国值与区域加权汇总值互相校验");
  console.log("");
});
