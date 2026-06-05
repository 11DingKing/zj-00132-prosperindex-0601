const INDICATORS = [
  {
    code: 'business_volume',
    name: '业务总量',
    weight: 0.25,
    direction: 'positive',
    description: '物流企业当期完成业务量的总体情况'
  },
  {
    code: 'new_orders',
    name: '新订单',
    weight: 0.15,
    direction: 'positive',
    description: '物流企业当期新签订的订单数量'
  },
  {
    code: 'inventory_turnover',
    name: '库存周转次数',
    weight: 0.10,
    direction: 'positive',
    description: '库存货物周转的快慢程度'
  },
  {
    code: 'equipment_utilization',
    name: '设备利用率',
    weight: 0.10,
    direction: 'positive',
    description: '物流设备的使用效率'
  },
  {
    code: 'capital_turnover',
    name: '资金周转率',
    weight: 0.08,
    direction: 'positive',
    description: '资金周转的速度'
  },
  {
    code: 'operating_cost',
    name: '主营业务成本',
    weight: 0.12,
    direction: 'negative',
    description: '物流企业主要业务的成本支出（逆向指标，升高为负面）'
  },
  {
    code: 'employees',
    name: '从业人员',
    weight: 0.10,
    direction: 'positive',
    description: '物流企业从业人员数量变化'
  },
  {
    code: 'fixed_asset_investment',
    name: '固定资产投资完成额',
    weight: 0.05,
    direction: 'positive',
    description: '固定资产投资的完成情况'
  },
  {
    code: 'business_activity_expectation',
    name: '业务活动预期',
    weight: 0.05,
    direction: 'positive',
    description: '对未来三个月业务活动水平的预期'
  }
];

const PROSPERITY_THRESHOLD = 50;

module.exports = {
  INDICATORS,
  PROSPERITY_THRESHOLD
};
