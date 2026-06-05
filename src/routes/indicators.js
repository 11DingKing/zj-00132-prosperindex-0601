const express = require('express');
const router = express.Router();
const { getAllIndicators } = require('../services/calculator');

router.get('/', (req, res) => {
  try {
    const indicators = getAllIndicators();
    res.json({
      success: true,
      data: indicators.map(i => ({
        id: i.id,
        code: i.code,
        name: i.name,
        weight: i.weight,
        weightPercent: `${(i.weight * 100).toFixed(0)}%`,
        direction: i.direction,
        directionText: i.direction === 'positive' ? '正向指标' : '逆向指标',
        description: i.description
      }))
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

module.exports = router;
