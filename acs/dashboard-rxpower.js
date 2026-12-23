// Helper function to analyze RX Power from devices
export const getRxPowerDistribution = (devices, thresholds = null) => {
  // Default thresholds if not provided
  const excellent = thresholds?.excellent ?? -21;
  const fair = thresholds?.fair ?? -25;
  
  // Default structure for RX Power distribution
  const rxPowerData = {
    excellent: 0, // >= excellent threshold
    fair: 0,      // >= fair threshold (but < excellent)
    poor: 0,      // < fair threshold
    na: 0         // Undefined or null
  };
  
  // Count devices by RX power level
  devices.forEach(device => {
    if (!device.rxpower) {
      rxPowerData.na++;
    } else {
      const rxPower = parseFloat(device.rxpower);
      if (isNaN(rxPower)) {
        rxPowerData.na++;
      } else if (rxPower >= excellent) {
        rxPowerData.excellent++;
      } else if (rxPower >= fair) {
        rxPowerData.fair++;
      } else {
        rxPowerData.poor++;
      }
    }
  });
  
  // Calculate total devices
  const totalDevices = rxPowerData.excellent + rxPowerData.fair + rxPowerData.poor + rxPowerData.na;
  
  // Create format for pie chart with colors matching rxPowerUtils.ts
  return {
    labels: ["Excellent", "Fair", "Poor", "N/A"],
    series: [
      rxPowerData.excellent,
      rxPowerData.fair,
      rxPowerData.poor,
      rxPowerData.na
    ],
    colors: [
      '#10B981', // green-500 for Excellent
      '#FBBF24', // yellow-400 for Fair  
      '#EF4444', // red-500 for Poor
      '#9CA3AF'  // gray-400 for N/A (consistent with rxPowerUtils)
    ],
    totalDevices: totalDevices
  };
};