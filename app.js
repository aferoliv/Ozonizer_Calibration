/* eslint-disable no-undef */
// App principal para aquisição via Web Serial 
// VERSÃO MESCLADA: Combina funcionalidades das Versões 1 e 2
// - Controle eixo Y, salvamento automático, canais adicionais, auto-exportação (V2)
// - Sistema de beep, logging detalhado, validação de intervalo, configuração flexível (V1)
// 02/09/2025 - Mesclagem personalizada

document.addEventListener("DOMContentLoaded", () => {
  // ===== Utilidades =====
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);
  const nowFmt = () => {
    const d = new Date();
    return { date: d.toLocaleDateString(), time: d.toLocaleTimeString() };
  };
  const stamp = () => { 
    const d = new Date(); 
    const p = (n)=>String(n).padStart(2,'0'); 
    return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`; 
  };
  
  // Sistema de beep (da Versão 1)
  const beep = (dur = 120, freq = 440) => {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = freq;
    osc.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur / 1000);
  };
  
  const csvFromRows = (rows, headers) => { 
    if (!rows?.length) return ''; 
    const body = rows.map(r=>headers.map(h=>r[h] ?? '').join(',')).join('\n'); 
    return [headers.join(','), body].join('\n'); 
  };
  
  // Função de smoothing (média móvel)
  const movingAverage = (data, windowSize) => {
    if (!data || data.length === 0 || windowSize <= 1) return data;
    
    const result = [];
    const halfWindow = Math.floor(windowSize / 2);
    
    for (let i = 0; i < data.length; i++) {
      let sum = 0;
      let count = 0;
      
      const start = Math.max(0, i - halfWindow);
      const end = Math.min(data.length - 1, i + halfWindow);
      
      for (let j = start; j <= end; j++) {
        if (data[j] !== undefined && data[j] !== null && !isNaN(data[j])) {
          sum += data[j];
          count++;
        }
      }
      
      result[i] = count > 0 ? sum / count : data[i];
    }
    
    return result;
  };
  
  // Função robusta para análise de sinal em janelas deslizantes
  const analyzeSignalWindowed = (data, timeData, totalDurationMs) => {
    if (!data || data.length < 20) return null;
    
    const windowSize = parseInt(els.smoothWindowInput.value) || 5;
    const smoothedData = movingAverage(data, windowSize);
    
    // Configurações para análise em janelas
    const windowDurationMs = Math.min(5000, totalDurationMs / 6); // janelas de 5s ou 1/6 do tempo total
    const minWindowPoints = Math.max(10, Math.floor(data.length / 10)); // mínimo 10 pontos por janela
    
    // Converter janela de tempo para pontos
    const avgInterval = totalDurationMs / data.length;
    const windowPoints = Math.max(minWindowPoints, Math.floor(windowDurationMs / avgInterval));
    
    console.log(`🔍 ANÁLISE EM JANELAS: janela=${windowDurationMs}ms, pontos=${windowPoints}, total=${data.length}`);
    
    // Analisar inclinações em janelas deslizantes
    const windowAnalysis = [];
    for (let start = 0; start + windowPoints < smoothedData.length; start += Math.floor(windowPoints / 2)) {
      const end = Math.min(start + windowPoints, smoothedData.length - 1);
      const windowData = smoothedData.slice(start, end + 1);
      const windowTime = timeData.slice(start, end + 1);
      
      if (windowData.length < 5) continue;
      
      // Regressão linear para esta janela
      const slope = calculateLinearRegression(windowTime, windowData);
      const variance = calculateVariance(windowData);
      const meanValue = windowData.reduce((a, b) => a + b, 0) / windowData.length;
      
      windowAnalysis.push({
        start,
        end,
        centerTime: (windowTime[0] + windowTime[windowTime.length - 1]) / 2,
        slope: slope.slope,
        correlation: slope.correlation,
        variance,
        meanValue,
        signalChange: windowData[windowData.length - 1] - windowData[0]
      });
    }
    
    if (windowAnalysis.length === 0) return null;
    
    // Encontrar a janela com maior inclinação significativa
    const significantWindows = windowAnalysis.filter(w => 
      Math.abs(w.slope) > 0.001 && // inclinação mínima
      w.correlation > 0.7 && // boa correlação linear
      w.variance > 0.001 // variação mínima nos dados
    );
    
    console.log(`📊 JANELAS SIGNIFICATIVAS: ${significantWindows.length}/${windowAnalysis.length}`);
    
    if (significantWindows.length === 0) {
      return {
        slope: "0.0000",
        riseTime: "0.00",
        signalVariation: "0.000",
        status: "no_significant_change",
        windowAnalysis
      };
    }
    
    // Ordenar por magnitude da inclinação
    significantWindows.sort((a, b) => Math.abs(b.slope) - Math.abs(a.slope));
    const bestWindow = significantWindows[0];
    
    // Expandir análise ao redor da melhor janela para capturar toda a rampa
    const expandedStart = Math.max(0, bestWindow.start - windowPoints);
    const expandedEnd = Math.min(smoothedData.length - 1, bestWindow.end + windowPoints);
    
    const finalData = smoothedData.slice(expandedStart, expandedEnd + 1);
    const finalTime = timeData.slice(expandedStart, expandedEnd + 1);
    
    const finalSlope = calculateLinearRegression(finalTime, finalData);
    const riseTime = (finalTime[finalTime.length - 1] - finalTime[0]) / 1000;
    const signalVariation = finalData[finalData.length - 1] - finalData[0];
    
    console.log(`📈 MELHOR JANELA: início=${bestWindow.start}, fim=${bestWindow.end}, inclinação=${bestWindow.slope.toFixed(6)}`);
    
    return {
      slope: finalSlope.slope.toFixed(6),
      riseTime: riseTime.toFixed(2),
      signalVariation: signalVariation.toFixed(4),
      correlation: finalSlope.correlation.toFixed(3),
      bestWindowIndex: windowAnalysis.indexOf(bestWindow),
      windowAnalysis,
      rampStart: expandedStart,
      rampEnd: expandedEnd,
      smoothedData
    };
  };
  
  // Função auxiliar para calcular regressão linear
  const calculateLinearRegression = (xData, yData) => {
    const n = xData.length;
    if (n < 2) return { slope: 0, intercept: 0, correlation: 0 };
    
    const sumX = xData.reduce((a, b) => a + b, 0);
    const sumY = yData.reduce((a, b) => a + b, 0);
    const sumXY = xData.reduce((sum, x, i) => sum + x * yData[i], 0);
    const sumX2 = xData.reduce((sum, x) => sum + x * x, 0);
    const sumY2 = yData.reduce((sum, y) => sum + y * y, 0);
    
    const slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
    const intercept = (sumY - slope * sumX) / n;
    
    // Calcular coeficiente de correlação
    const numerator = n * sumXY - sumX * sumY;
    const denominator = Math.sqrt((n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY));
    const correlation = denominator === 0 ? 0 : numerator / denominator;
    
    return { slope, intercept, correlation };
  };
  
  // Função auxiliar para calcular variância
  const calculateVariance = (data) => {
    const mean = data.reduce((a, b) => a + b, 0) / data.length;
    const variance = data.reduce((sum, x) => sum + Math.pow(x - mean, 2), 0) / data.length;
    return variance;
  };
  const downloadXLSX = (rows, filename, headers, sheetName = 'Dados') => {
    if (!rows?.length || !window.XLSX) {
      console.warn('Sem dados para exportar ou biblioteca XLSX não carregada');
      return;
    }
    
    // Criar dados formatados para o Excel
    const data = [headers, ...rows.map(row => headers.map(h => row[h] ?? ''))];
    
    // Criar workbook e worksheet
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(data);
    
    // Configurar larguras das colunas
    const colWidths = headers.map(header => {
      const maxLength = Math.max(
        header.length,
        ...rows.slice(0, 100).map(row => String(row[header] || '').length) // Verificar apenas 100 primeiras linhas para performance
      );
      return { width: Math.min(Math.max(maxLength + 2, 10), 30) }; // Min 10, max 30 caracteres
    });
    ws['!cols'] = colWidths;
    
    // Adicionar worksheet ao workbook
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    
    // Download do arquivo
    XLSX.writeFile(wb, filename);
    
    console.log(`✅ Arquivo Excel exportado: ${filename}`);
  };
  
  // Manter função CSV para compatibilidade/backup
  const downloadCSV = (rows, filename, headers) => {
    const csv = csvFromRows(rows, headers);
    if (!csv) return;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
  };
  const downloadJSON = (obj, filename) => {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
  };

  // ===== Elementos =====
  const els = {
    instrumentSelect: $("#instrument"),
    toggleButton: $("#toggle-button"),
    readIntervalValue: $("#read-interval-value"), // Versão 1
    readIntervalUnit: $("#read-interval-unit"),   // Versão 1
    intervalWarning: $("#interval-warning"),      // Versão 1
    realTimeChartCtx: $("#real-time-chart").getContext("2d"),
    experimentChartCtx: $("#experiment-chart").getContext("2d"),
    derivativeChartCtx: $("#derivative-chart").getContext("2d"),
    realTimeTableHead: $("#real-time-table-head"),
    realTimeTableBody: $("#real-time-table-body"),
    experimentTableHead: $("#experiment-table-head"),
    experimentTableBody: $("#experiment-table-body"),
    addExperimentDataButton: $("#add-experiment-data-button"),
    stopExperimentButton: $("#stop-experiment-button"),
    downloadRealTimeDataButton: $("#download-real-time-data-button"),
    downloadExperimentDataButton: $("#download-experiment-data-button"),
    downloadDerivativeDataButton: $("#download-derivative-data-button"),
    maxPointsInput: $("#max-points"),
    yMinInput: $("#rt-y-min"),        // Versão 2
    yMaxInput: $("#rt-y-max"),        // Versão 2
    autoYScale: $("#auto-y-scale"),   // Auto escala Y
    rtFieldSelect: $("#rt-field-select"), // Versão 2
    clearDataButton: $("#clear-data-button"),
    status: $("#status"),
    portInfo: $("#port-info"),
    fileInput: $("#profile-file"),
    profileActions: $("#profile-actions"),
    saveDefault: $("#save-default"),
    supportWarning: $("#support-warning"),
    languageSelect: $("#languageSelect"), // Internacionalização
    // Auto-export (Versão 2)
    autoexportStatus: $("#autoexport-status"),
    btnAutoFolder: $("#btn-autoexport-folder"),
    btnAutoDisable: $("#btn-autoexport-disable"),
    btnExportNow: $("#btn-export-now"),
    // Novos elementos para análise de titulação
    smoothWindowInput: $("#smooth-window"),
    autoAnalysisCheckbox: $("#auto-analysis"),
    analysisPanel: $("#analysis-panel"),
    slopeValue: $("#slope-value"),
    riseTimeValue: $("#rise-time-value"),
    signalVariationValue: $("#signal-variation-value"),
    analysisStatus: $("#analysis-status"),
  };

  // ===== Sistema de Internacionalização =====
  const translations = {
    pt: {
      // Cabeçalho
      dataAcquisition: "Aquisição de Dados de Instrumentos",
      language: "Idioma",
      portuguese: "Português",
      english: "English",
      
      // Auto-export
      autoExport: "Auto-export: Off",
      autoExportFolder: "Auto-export folder…",
      disable: "Desabilitar",
      exportNow: "Exportar agora",
      instructions: "Instruções",
      
      // Conexão
      connection: "Conexão",
      instrument: "Instrumento",
      interval: "Intervalo",
      milliseconds: "ms",
      seconds: "s",
      minutes: "min",
      hours: "h",
      
      // Botões e status
      connect: "Conectar",
      disconnect: "Desconectar",
      connected: "Conectado",
      disconnected: "Desconectado",
      
      // Seções principais
      realTimeReading: "Leitura em Tempo Real",
      titration: "Janela de Calibração",
      derivative: "Derivada",
      
      // Tabelas
      time: "Hora",
      reading: "Leitura",
      volume: "Volume (µL)",
      
      // Botões de ação
      start: "Start",
      add: "Add",
      stop: "Stop",
      clearData: "Limpar dados",
      
      // Análise de titulação
      smoothWindow: "Janela suavização",
      autoAnalysis: "Auto análise",
      analysisResults: "Resultados da Análise",
      slope: "Inclinação",
      riseTime: "Tempo subida",
      signalVariation: "Variação sinal",
      status: "Status",
      collecting: "Coletando",
      analyzing: "Analisando",
      completed: "Concluído",
      stable: "Estável",
      
      // Downloads
      downloadRealTime: "Download – Tempo Real (XLSX)",
      downloadTitration: "Download – Titulação (XLSX)",
      downloadDerivative: "Download – Derivada (XLSX)",
      
      // Gráficos
      pointsInChart: "Pontos no gráfico",
      yMin: "Y min",
      yMax: "Y max",
      autoScale: "Auto Y",
      channel: "Canal (Real-time)"
    },
    
    en: {
      // Header
      dataAcquisition: "Instrument Data Acquisition",
      language: "Language",
      portuguese: "Português",
      english: "English",
      
      // Auto-export
      autoExport: "Auto-export: Off",
      autoExportFolder: "Auto-export folder…",
      disable: "Disable",
      exportNow: "Export now",
      instructions: "Instructions",
      
      // Connection
      connection: "Connection",
      instrument: "Instrument",
      interval: "Interval",
      milliseconds: "ms",
      seconds: "s",
      minutes: "min",
      hours: "h",
      
      // Buttons and status
      connect: "Connect",
      disconnect: "Disconnect",
      connected: "Connected",
      disconnected: "Disconnected",
      
      // Main sections
      realTimeReading: "Real-time Reading",
      titration: "Calibration Window",
      derivative: "Derivative",
      
      // Tables
      time: "Time",
      reading: "Reading",
      volume: "Volume (µL)",
      
      // Action buttons
      start: "Start",
      add: "Add",
      stop: "Stop",
      clearData: "Clear data",
      
      // Titration analysis
      smoothWindow: "Smooth window",
      autoAnalysis: "Auto analysis",
      analysisResults: "Analysis Results",
      slope: "Slope",
      riseTime: "Rise time",
      signalVariation: "Signal variation",
      status: "Status",
      collecting: "Collecting",
      analyzing: "Analyzing",
      completed: "Completed",
      stable: "Stable",
      
      // Downloads
      downloadRealTime: "Download – Real-time (XLSX)",
      downloadTitration: "Download – Titration (XLSX)",
      downloadDerivative: "Download – Derivative (XLSX)",
      
      // Charts
      pointsInChart: "Points in chart",
      yMin: "Y min",
      yMax: "Y max",
      autoScale: "Auto Y",
      channel: "Channel (Real-time)"
    }
  };

  let currentLanguage = localStorage.getItem('app-language') || 'pt';

  function applyTranslations(lang) {
    currentLanguage = lang;
    localStorage.setItem('app-language', lang);
    
    // Atualiza todos os elementos com data-i18n
    document.querySelectorAll('[data-i18n]').forEach(element => {
      const key = element.getAttribute('data-i18n');
      if (translations[lang] && translations[lang][key]) {
        element.textContent = translations[lang][key];
      }
    });
    
    // Atualiza elementos específicos que não usam data-i18n
    updateDynamicLabels(lang);
    
    // Atualiza o seletor de idioma
    if (els.languageSelect) {
      els.languageSelect.value = lang;
    }
    
    // Atualiza o lang do HTML
    document.documentElement.lang = lang === 'pt' ? 'pt-BR' : 'en-US';
  }

  function updateDynamicLabels(lang) {
    // Atualiza botão conectar/desconectar
    if (els.toggleButton) {
      const isConnected = els.toggleButton.textContent.includes('Desconectar') || els.toggleButton.textContent.includes('Disconnect');
      els.toggleButton.textContent = isConnected ? translations[lang].disconnect : translations[lang].connect;
    }
    
    // Atualiza status de conexão
    if (els.status) {
      const currentStatus = els.status.textContent;
      if (currentStatus.includes('Conectado') || currentStatus.includes('Connected')) {
        els.status.textContent = translations[lang].connected;
      } else if (currentStatus.includes('Desconectado') || currentStatus.includes('Disconnected')) {
        els.status.textContent = translations[lang].disconnected;
      }
    }
    
    // Atualiza botão Start/Add
    if (els.addExperimentDataButton) {
      const currentText = els.addExperimentDataButton.textContent;
      if (currentText === 'Start') {
        els.addExperimentDataButton.textContent = translations[lang].start;
      } else if (currentText === 'Add') {
        els.addExperimentDataButton.textContent = translations[lang].add;
      }
    }
    
    // Atualiza botão Stop
    if (els.stopExperimentButton) {
      els.stopExperimentButton.textContent = translations[lang].stop;
    }
    
    // Atualiza labels dos botões de download
    if (els.downloadRealTimeDataButton) {
      els.downloadRealTimeDataButton.textContent = translations[lang].downloadRealTime;
    }
    if (els.downloadExperimentDataButton) {
      els.downloadExperimentDataButton.textContent = translations[lang].downloadTitration;
    }
    if (els.downloadDerivativeDataButton) {
      els.downloadDerivativeDataButton.textContent = translations[lang].downloadDerivative;
    }
    
    // Atualiza labels dos campos
    const pointsLabel = document.querySelector('label[for="max-points"]');
    if (pointsLabel) pointsLabel.textContent = translations[lang].pointsInChart;
    
    const yMinLabel = document.querySelector('label[for="rt-y-min"]');
    if (yMinLabel) yMinLabel.textContent = translations[lang].yMin;
    
    const yMaxLabel = document.querySelector('label[for="rt-y-max"]');
    if (yMaxLabel) yMaxLabel.textContent = translations[lang].yMax;
    
    const channelLabel = document.querySelector('label[for="rt-field-select"]');
    if (channelLabel) channelLabel.textContent = translations[lang].channel;
    

    
    const clearBtn = document.getElementById('clear-data-button');
    if (clearBtn) clearBtn.textContent = translations[lang].clearData;
    
    // Atualiza títulos das seções
    const rtTitle = document.querySelector('.col-md-5 h5');
    if (rtTitle) rtTitle.textContent = translations[lang].realTimeReading;
    
    const titTitle = document.querySelector('.col-md-4 h5');
    if (titTitle) titTitle.textContent = translations[lang].titration;
    
    const derTitle = document.querySelector('.col-md-3 h5');
    if (derTitle) derTitle.textContent = translations[lang].derivative;
  }

  // ===== Estado =====
  let port, reader, readTimer, updateTimer;
  let buf = "";
  let last = null; // {pH, temperature, ...}
  let rt = [], tit = [], der = [];
  let readCount = 0, titCount = 0;
  let connected = false;
  let profiles = [];
  let currentProfile = null; // Versão 2
  let rtYMin = null, rtYMax = null; // Versão 2
  let rtField = null; // Versão 2
  
  // Estado da análise de titulação em tempo real
  let titrationMode = false; // true quando Start foi clicado
  let titrationData = []; // dados coletados durante a titulação
  let titrationStartTime = null;
  let analysisResults = {
    slope: null,
    riseTime: null,
    signalVariation: null,
    status: 'waiting'
  };

  // ===== Autosave (da Versão 2) =====
  const SESSION_KEY = "serialpha:autosave:v3";
  const MAX_AUTOSAVE_ROWS = 5000;
  const prune = (arr)=> Array.isArray(arr)&&arr.length>MAX_AUTOSAVE_ROWS ? arr.slice(-MAX_AUTOSAVE_ROWS) : arr;
  
  function persistSession(reason = ""){
    try {
      const payload = { 
        ts: Date.now(), 
        reason, 
        rt: prune(rt), 
        tit: prune(tit), 
        der: prune(der), 
        meta: { 
          readCount, 
          titCount, 
          rtYMin, 
          rtYMax, 
          rtField, 
          rtFields: getRTFields() 
        } 
      };
      localStorage.setItem(SESSION_KEY, JSON.stringify(payload));
      console.log("💾 SESSÃO PERSISTIDA:", reason); // Logging detalhado (V1)
    } catch(e){ 
      console.warn('❌ ERRO persistSession:', e); // Logging detalhado (V1)
    }
  }
  
  function restoreSession(){
    try {
      const saved = localStorage.getItem(SESSION_KEY); 
      if (!saved) return;
      const s = JSON.parse(saved);
      rt = Array.isArray(s.rt)?s.rt:[]; 
      tit = Array.isArray(s.tit)?s.tit:[]; 
      der = Array.isArray(s.der)?s.der:[];
      readCount = Number(s.meta?.readCount)||rt.length; 
      titCount = Number(s.meta?.titCount)||tit.length;
      rtYMin = s.meta?.rtYMin ?? null; 
      rtYMax = s.meta?.rtYMax ?? null; 
      rtField = s.meta?.rtField ?? rtField;
      
      updateProfileUI(currentProfile, Array.isArray(s.meta?.rtFields) ? s.meta.rtFields : null);
      if (rtYMin !== null && rtYMin !== "") els.yMinInput.value = rtYMin;
      if (rtYMax !== null && rtYMax !== "") els.yMaxInput.value = rtYMax;
      if (rtField && els.rtFieldSelect.querySelector(`option[value="${rtField}"]`)) els.rtFieldSelect.value = rtField;
      
      renderRTHeaders();
      renderExperimentHeaders();
      renderTable(els.realTimeTableBody, rt, getRTHeaders());
      renderTable(els.experimentTableBody, tit, getExperimentHeaders());
      
      if (charts.rt) {
        charts.rt.data.datasets[0].data = rt.map(d=>({x:d.read,y:d[rtField]})).filter(p=>p.y !== undefined);
        applyYAxisLimits(); 
        applyYAxisLabel(); 
        charts.rt.update();
      }
      if (charts.tit){ 
        const primaryField = getPrimaryField();
        charts.tit.data.datasets[0].data = tit.map(r=>({x:r.volume,y:r[primaryField]})); 
        charts.tit.update(); 
      }
      if (charts.der){ 
        charts.der.data.datasets[0].data = der.map(r=>({x:r.averageVolume,y:r.derivativeValue})); 
        charts.der.update(); 
      }
      if (tit.length) els.addExperimentDataButton.textContent = 'Add';
      toggleDownloads();
      
      console.log("🔄 SESSÃO RESTAURADA:", s.reason || "unknown"); // Logging detalhado (V1)
    } catch(e){ 
      console.warn('❌ ERRO restoreSession:', e); // Logging detalhado (V1)
    }
  }
  
  async function requestPersistentStorage(){ 
    try{ 
      if(navigator.storage?.persist) {
        const granted = await navigator.storage.persist();
        console.log("💾 ARMAZENAMENTO PERSISTENTE:", granted ? "CONCEDIDO" : "NEGADO"); // Logging (V1)
      }
    }catch(e){
      console.warn("❌ ERRO requestPersistentStorage:", e); // Logging (V1)
    } 
  }

  // ===== File System Access (auto-export da Versão 2) =====
  const fs = { dirHandle: null };
  const idbName = 'serialpha-idb', store = 'kvs';
  
  function idbOpen(){ 
    return new Promise((res,rej)=>{ 
      const r = indexedDB.open(idbName,1); 
      r.onupgradeneeded = ()=>{ r.result.createObjectStore(store); }; 
      r.onsuccess=()=>res(r.result); 
      r.onerror=()=>rej(r.error); 
    }); 
  }
  
  async function idbSet(key, val){ 
    const db = await idbOpen(); 
    return new Promise((res,rej)=>{ 
      const tx = db.transaction(store,'readwrite'); 
      tx.objectStore(store).put(val,key); 
      tx.oncomplete=()=>res(); 
      tx.onerror=()=>rej(tx.error); 
    }); 
  }
  
  async function idbGet(key){ 
    const db = await idbOpen(); 
    return new Promise((res,rej)=>{ 
      const tx = db.transaction(store); 
      const req = tx.objectStore(store).get(key); 
      req.onsuccess=()=>res(req.result); 
      req.onerror=()=>rej(req.error); 
    }); 
  }
  
  async function verifyPermission(handle, write){ 
    if (!handle) return false; 
    const opts = write? { mode:'readwrite' } : {}; 
    if ((await handle.queryPermission?.(opts)) === 'granted') return true; 
    return (await handle.requestPermission?.(opts)) === 'granted'; 
  }
  
  async function chooseExportFolder(){
    if (!window.showDirectoryPicker) { 
      alert('Seu navegador não suporta File System Access. Usarei downloads como fallback.'); 
      return; 
    }
    try{
      const dir = await window.showDirectoryPicker();
      if (await verifyPermission(dir,true)) { 
        fs.dirHandle = dir; 
        await idbSet('autoExportDir', dir); 
        updateAutoExportUI(); 
        console.log("📁 PASTA AUTO-EXPORT SELECIONADA"); // Logging (V1)
      }
    } catch(e){ 
      console.log("📁 SELEÇÃO DE PASTA CANCELADA"); // Logging (V1)
    }
  }
  
  async function restoreExportFolder(){
    try{
      const saved = await idbGet('autoExportDir');
      if (saved && await verifyPermission(saved,true)) { 
        fs.dirHandle = saved; 
        console.log("📁 PASTA AUTO-EXPORT RESTAURADA"); // Logging (V1)
      }
    } catch(e){
      console.warn("❌ ERRO restoreExportFolder:", e); // Logging (V1)
    }
    updateAutoExportUI();
  }
  
  function updateAutoExportUI(){ 
    const on = !!fs.dirHandle; 
    els.autoexportStatus.textContent = on? 'Auto-export: On' : 'Auto-export: Off'; 
    els.btnAutoDisable.disabled = !on; 
  }
  
  async function writeTextFile(dirHandle, filename, text){ 
    const fh = await dirHandle.getFileHandle(filename, { create:true }); 
    const w = await fh.createWritable(); 
    await w.write(text); 
    await w.close(); 
  }
  
  async function writeXLSXFile(dirHandle, filename, rows, headers, sheetName) {
    if (!window.XLSX || !rows?.length) return;
    
    const data = [headers, ...rows.map(row => headers.map(h => row[h] ?? ''))];
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(data);
    
    // Configurar larguras das colunas
    const colWidths = headers.map(header => {
      const maxLength = Math.max(
        header.length,
        ...rows.slice(0, 50).map(row => String(row[header] || '').length)
      );
      return { width: Math.min(Math.max(maxLength + 2, 10), 25) };
    });
    ws['!cols'] = colWidths;
    
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    
    // Converter para array buffer
    const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    
    // Salvar arquivo
    const fh = await dirHandle.getFileHandle(filename, { create: true });
    const writable = await fh.createWritable();
    await writable.write(wbout);
    await writable.close();
  }
  
  async function exportAllToFolder(prefix){
    if (!fs.dirHandle) return false;
    try{
      const ts = stamp();
      if (rt.length){ 
        await writeXLSXFile(fs.dirHandle, `${prefix}_tempo_real_${ts}.xlsx`, rt, getRTHeaders(), 'Tempo Real'); 
      }
      if (tit.length){ 
        await writeXLSXFile(fs.dirHandle, `${prefix}_titulacao_${ts}.xlsx`, tit, getExperimentHeaders(), 'Titulação'); 
      }
      if (der.length){ 
        await writeXLSXFile(fs.dirHandle, `${prefix}_derivada_${ts}.xlsx`, der, ["averageVolume","derivativeValue"], 'Derivada'); 
      }
      console.log("📤 EXPORTAÇÃO XLSX PARA PASTA CONCLUÍDA:", prefix);
      return true;
    } catch(e){ 
      console.warn('❌ ERRO exportAllToFolder (XLSX):', e);
      return false; 
    }
  }
  
  function exportAllDownloads(prefix){
    const ts = stamp();
    if (rt.length) downloadCSV(rt, `${prefix}_real_time_${ts}.csv`, getRTHeaders());
    if (tit.length) downloadCSV(tit, `${prefix}_titration_${ts}.csv`, getExperimentHeaders());
    if (der.length) downloadCSV(der, `${prefix}_derivative_${ts}.csv`, ["averageVolume","derivativeValue"]);
    console.log("📥 DOWNLOAD DE ARQUIVOS CONCLUÍDO:", prefix); // Logging (V1)
  }


  // ===== Perfis (combinado das duas versões) =====
  const DEFAULT_PROFILES = [
     {
      name: "Sensor Fotométrico: AS7341 - ",
      serial: { baudRate: 115200, dataBits: 8, stopBits: 1, parity: "none" },
      parser: { 
        delimiter: ",", 
        lineTerminator: "\n", 
        fields: ["ms", "F1_415", "F2_445", "F3_480", "F4_515", "F5_555", "F6_590", "F7_630", "F8_680", "CLEAR", "NIR"], 
        map: { 
          "ms": 0, "F1_415": 1, "F2_445": 2, "F3_480": 3, "F4_515": 4, 
          "F5_555": 5, "F6_590": 6, "F7_630": 7, "F8_680": 8, "CLEAR": 9, "NIR": 10 
        },
        validation: { 
          "ms": { min: 0 },
          "F1_415": { min: 0 }, "F2_445": { min: 0 }, "F3_480": { min: 0 }, "F4_515": { min: 0 },
          "F5_555": { min: 0 }, "F6_590": { min: 0 }, "F7_630": { min: 0 }, "F8_680": { min: 0 },
          "CLEAR": { min: 0 }, "NIR": { min: 0 }
        }
      },
      units: { 
        "ms": "ms", "F1_415": "counts", "F2_445": "counts", "F3_480": "counts", "F4_515": "counts",
        "F5_555": "counts", "F6_590": "counts", "F7_630": "counts", "F8_680": "counts", 
        "CLEAR": "counts", "NIR": "counts" 
      },
      timing: { minInterval: 10 } // tempo mínimo de coleta
    },
    {
      name: " pHmetro Tipo M210 : pH",
      serial: { baudRate: 9600, dataBits: 8, stopBits: 1, parity: "none" },
      parser: { delimiter: ",", lineTerminator: "\r", fields: ["pH", "temperature"], map: { pH: 0, temperature: 1 },
                validation: { pH: { min: 0, max: 14 } } },
      units: { pH: "", temperature: "°C" },
      timing: { minInterval: 2000 } // 2 segundo mínimo (V1)
    },
    {
      name: " pHmetro Tipo M210:  Diferença Potencial Elétrico",
      serial: { baudRate: 9600, dataBits: 8, stopBits: 1, parity: "none" },
      parser: { delimiter: ",", lineTerminator: "\r", fields: ["potencial", "temperature"], map: { potencial: 0, temperature: 1 } },
      units: { potencial: "mV", temperature: "°C" },
      timing: { minInterval: 2000 } // 2 segundo mínimo (V1)
    },
    
    {
      name: "pH 450C",
      serial: { baudRate: 115200, dataBits: 8, stopBits: 1, parity: "none" },
      parser: { delimiter: ";", lineTerminator: "\r\n", fields: ["pH", "temperature"], map: { pH: 0, temperature: 1 } },
      units: { signal:"bit", temperature: "°C" },
      timing: { minInterval: 20 } // 20 milisegundos mínimo (V1)
    },
    {
      name: "ADS_continuous – Arduino",
      serial: { baudRate: 9600, dataBits: 8, stopBits: 1, parity: "none" },
      parser: { delimiter: ";", lineTerminator: "\n", fields: ["pH"], map: { pH: 0 } },
      units: { pH: "" },
      timing: { minInterval: 20 } // 20 milisegundos mínimo (V1)
    },
    {
      name: "AS7341 – FIA",
      serial: { baudRate: 115200, dataBits: 8, stopBits: 1, parity: "none" },
      parser: { delimiter: ";", lineTerminator: "\n", fields:["pH","ch1","ch2","ch3","ch4","ch5","ch6","ch7","clear","nir"], map:{ "pH":0, "ch1":1, "ch2":2, "ch3":3, "ch4":4, "ch5":5, "ch6":6, "ch7":7, "clear":8, "nir":9 }
      },
      units: {"pH": "a.u." },
      timing: { minInterval: 50 } // 0.05 segundos mínimo (V1)
    },{
      name: "pH Meter 2 (19200),8,1,none",
      serial: { baudRate: 19200, dataBits: 8, stopBits: 1, parity: "none" },
      parser: { delimiter: ",", lineTerminator: "\r\n", fields: ["pH", "temperature"], map: { pH: 0, temperature: 1 } },
      units: { pH: "", temperature: "°C" },
      timing: { minInterval: 500 } // 0.5 segundos mínimo (V1)
    }
  ];

  // ===== Funções de conversão de tempo (da Versão 1) =====
  function convertToMilliseconds(value, unit) {
    const num = parseFloat(value);
    if (isNaN(num) || num <= 0) return null;
    
    switch (unit) {
      case 'ms': return num;
      case 's': return num * 1000;
      case 'min': return num * 60 * 1000;
      case 'h': return num * 60 * 60 * 1000;
      default: return null;
    }
  }

  function formatTime(ms) {
    if (ms < 1000) return `${ms} ms`;
    if (ms < 60000) return `${ms / 1000} s`;
    if (ms < 3600000) return `${ms / 60000} min`;
    return `${ms / 3600000} h`;
  }

  function validateInterval() {
    const prof = profiles[Number(els.instrumentSelect.value)];
    if (!prof) return true;

    const value = els.readIntervalValue.value;
    const unit = els.readIntervalUnit.value;
    const ms = convertToMilliseconds(value, unit);
    
    if (!ms) {
      showIntervalWarning("Valor de intervalo inválido");
      return false;
    }

    const minMs = prof.timing?.minInterval || 100;
    if (ms < minMs) {
      showIntervalWarning(`Intervalo mínimo para este instrumento: ${formatTime(minMs)}`);
      return false;
    }

    hideIntervalWarning();
    return true;
  }

  function showIntervalWarning(message) {
    els.intervalWarning.textContent = message;
    els.intervalWarning.style.display = 'block';
  }

  function hideIntervalWarning() {
    els.intervalWarning.style.display = 'none';
  }

  function getCurrentIntervalMs() {
    const value = els.readIntervalValue.value;
    const unit = els.readIntervalUnit.value;
    return convertToMilliseconds(value, unit) || 2000; // fallback para 2s
  }

  function loadProfiles() {
    const saved = localStorage.getItem("instrumentProfiles:v1");
    profiles = saved ? JSON.parse(saved) : DEFAULT_PROFILES;
    renderProfileOptions();
    applyProfileUIFromSelect(); // V2
  }
  
  function saveProfiles() {
    localStorage.setItem("instrumentProfiles:v1", JSON.stringify(profiles));
  }
  
  function renderProfileOptions() {
    els.instrumentSelect.innerHTML = "";
    profiles.forEach((p, i) => {
      const opt = document.createElement("option");
      opt.value = String(i);
      opt.textContent = p.name;
      els.instrumentSelect.add(opt);
    });
    const defIdx = Number(localStorage.getItem("instrumentProfiles:defaultIndex"));
    if (!Number.isNaN(defIdx) && profiles[defIdx]) els.instrumentSelect.value = String(defIdx);
  }

  // ===== Gráficos (combinado das duas versões) =====
  const mkCfg = (label, x, y, maintainAspectRatio = true) => ({
    type: "scatter",
    data: { datasets: [{ label, data: [], showLine: true, borderWidth: 1, pointRadius: 2 }] },
    options: {
      maintainAspectRatio,
      responsive: true,
      plugins: { legend: { display: false } },
      scales: { x: { type: "linear", title: { display: true, text: x } }, y: { title: { display: true, text: y } } }
    },
  });

  // Configuração específica para o gráfico de derivada (sem distorção - V1)
  const mkDerivativeCfg = (label, x, y) => ({
    type: "scatter",
    data: { datasets: [{ label, data: [], showLine: true, borderWidth: 1, pointRadius: 2 }] },
    options: {
      maintainAspectRatio: false, // CHAVE: Desabilita aspect ratio
      responsive: true,
      resizeDelay: 0, // Remove delay no redimensionamento
      plugins: { 
        legend: { display: false },
        // Força redraw no resize
        resize: {
          delay: 0
        }
      },
      scales: { 
        x: { 
          type: "linear", 
          title: { display: true, text: x }
        }, 
        y: { 
          title: { display: true, text: y }
        } 
      },
      // Configurações adicionais para evitar distorção
      animation: {
        duration: 0 // Remove animação que pode causar problemas
      },
      interaction: {
        intersect: false
      }
    },
  });

  const hasChart = typeof window.Chart === "function";
  const charts = {
    rt: hasChart ? new Chart(els.realTimeChartCtx, mkCfg("Tempo real", "# leitura", "valor")) : null,
    tit: hasChart ? new Chart(els.experimentChartCtx, mkCfg("Titulação", "Volume (µL)", "pH")) : null,
    der: hasChart ? new Chart(els.derivativeChartCtx, mkDerivativeCfg("Derivada", "Volume médio (µL)", "dpH/dV ×10³")) : null,
  };

  // Listener para redimensionamento da janela - força resize do gráfico de derivada (V1)
  if (hasChart && charts.der) {
    window.addEventListener('resize', () => {
      setTimeout(() => {
        charts.der.resize();
      }, 100);
    });
  }

  // ===== Profile → UI (da Versão 2) =====
  function getRTFields(){
    if (currentProfile?.parser?.fields?.length) return currentProfile.parser.fields.slice();
    if (rt.length) { const keys = Object.keys(rt[0]).filter(k => !['time','date','read'].includes(k)); if (keys.length) return keys; }
    return ["pH","temperature"];
  }
  
  function renderRTHeaders(){
    const cols = getRTHeaders();
    els.realTimeTableHead.innerHTML = `<tr>${cols.map(c => `<th>${c === 'time' ? 'Hora' : (c === 'read' ? 'Leitura' : c)}</th>`).join('')}</tr>`;
  }
  
  function renderExperimentHeaders(){
    const fields = getRTFields();
    
    let headers = ['<th>Hora</th>', '<th>Leitura</th>'];
    
    // Adicionar coluna de tempo relativo se houver dados de titulação
    if (titrationData && titrationData.length > 0) {
      headers.push('<th>Tempo (s)</th>');
    }
    
    // Adiciona TODOS os campos do perfil atual com suas unidades
    if (fields && fields.length > 0) {
      fields.forEach(field => {
        const unit = (currentProfile?.units && currentProfile.units[field]) ? ` (${currentProfile.units[field]})` : "";
        headers.push(`<th>${field}${unit}</th>`);
      });
    }
    
    els.experimentTableHead.innerHTML = `<tr>${headers.join('')}</tr>`;
  }
  
  function getExperimentHeaders(){
    const fields = getRTFields();
    
    // Incluir todos os canais disponíveis na tabela de titulação
    let headers = ["time", "read"];
    
    // Adicionar campo de tempo relativo se houver dados de titulação em tempo real
    if (titrationData && titrationData.length > 0) {
      headers.push("relativeTimeSeconds");
    }
    
    // Adicionar todos os campos do perfil atual
    if (fields && fields.length > 0) {
      headers = headers.concat(fields);
    }
    
    return headers;
  }
  
  function getPrimaryField(){
    const fields = getRTFields();
    return fields.includes("pH") ? "pH" : fields[0];
  }
  
  function getRTHeaders(){ return ["time","read", ...getRTFields()]; }
  
    function updateProfileUI(profile, fallbackFields = null){
    const fields = profile?.parser?.fields?.length ? profile.parser.fields : (fallbackFields || getRTFields());
    els.rtFieldSelect.innerHTML = "";
    fields.forEach((f)=>{
      const opt = document.createElement("option"); opt.value = f; opt.textContent = f; els.rtFieldSelect.add(opt);
    });
    if (rtField && fields.includes(rtField)) els.rtFieldSelect.value = rtField;
    else { rtField = fields.includes("pH") ? "pH" : fields[0]; els.rtFieldSelect.value = rtField; }
    
    // Atualiza todos os cabeçalhos e labels
    renderRTHeaders(); 
    renderExperimentHeaders();
    applyYAxisLabel();
    updateTitrationChartLabel();
    updateDerivativeChartLabel();
  }
  
  function applyProfileUIFromSelect(){
    currentProfile = profiles[Number(els.instrumentSelect.value)] || null;
    updateProfileUI(currentProfile);
  }

  // ===== Y limits (da Versão 2) =====
  function handleYLimitChange(){
    const isAutoScale = els.autoYScale.checked;
    
    if (isAutoScale) {
      els.yMinInput.disabled = true;
      els.yMaxInput.disabled = true;
      rtYMin = null; rtYMax = null;
    } else {
      els.yMinInput.disabled = false;
      els.yMaxInput.disabled = false;
      
      const minVal = els.yMinInput.value.trim();
      const maxVal = els.yMaxInput.value.trim();
      const minNum = minVal === "" ? null : Number(minVal);
      const maxNum = maxVal === "" ? null : Number(maxVal);
      const minValid = (minNum === null) || (!Number.isNaN(minNum));
      const maxValid = (maxNum === null) || (!Number.isNaN(maxNum));
      const orderValid = (minNum === null || maxNum === null) || (minNum < maxNum);
      els.yMinInput.classList.toggle("is-invalid", !minValid || !orderValid);
      els.yMaxInput.classList.toggle("is-invalid", !maxValid || !orderValid);
      if (minValid && maxValid && orderValid){
        rtYMin = minNum; rtYMax = maxNum;
      }
    }
    
    applyYAxisLimits(); 
    if (charts.rt) charts.rt.update(); 
    persistSession("rtYLimitsChange");
  }
  
  function applyYAxisLimits(){
    if (!charts.rt) return; const y = charts.rt.options.scales.y;
    if (rtYMin === null || rtYMin === "") delete y.min; else y.min = Number(rtYMin);
    if (rtYMax === null || rtYMax === "") delete y.max; else y.max = Number(rtYMax);
  }
  
  function applyYAxisLabel(){
    if (!charts.rt) return;
    const unit = (currentProfile?.units && currentProfile.units[rtField]) ? ` (${currentProfile.units[rtField]})` : "";
    charts.rt.options.scales.y.title.text = `${rtField}${unit}`;
  }
  
  function updateTitrationChartLabel(){
    if (!charts.tit) return;
    const selectedField = rtField || getPrimaryField();
    const unit = (currentProfile?.units && currentProfile.units[selectedField]) ? ` (${currentProfile.units[selectedField]})` : "";
    charts.tit.options.scales.y.title.text = `${selectedField}${unit}`;
    charts.tit.update('none');
  }
  
  function updateDerivativeChartLabel(){
    if (!charts.der) return;
    const selectedField = rtField || getPrimaryField();
    const unit = (currentProfile?.units && currentProfile.units[selectedField]) ? ` (${currentProfile.units[selectedField]})` : "";
    charts.der.options.scales.y.title.text = `d${selectedField}/dV${unit ? ` (${unit}/µL)` : ' ×10³'}`;
    charts.der.update('none');
  }

  // ===== Eventos =====
  els.toggleButton.addEventListener("click", async () => {
    if (connected) await disconnect(); else await connect();
  });
  
  // Evento para mudança de idioma
  els.languageSelect.addEventListener("change", (e) => {
    applyTranslations(e.target.value);
  });
  
  // Eventos para validação de intervalo (V1)
  els.readIntervalValue.addEventListener("input", validateInterval);
  els.readIntervalUnit.addEventListener("change", validateInterval);
  els.instrumentSelect.addEventListener("change", () => {
    validateInterval();
    applyProfileUIFromSelect(); // V2
  });
  
  els.maxPointsInput.addEventListener("change", () => { updateRTChart(); persistSession("maxPointsChange"); });
  els.yMinInput.addEventListener("change", handleYLimitChange); // V2
  els.yMaxInput.addEventListener("change", handleYLimitChange); // V2
  els.autoYScale.addEventListener("change", handleYLimitChange); // Auto escala
  els.rtFieldSelect.addEventListener("change", () => { 
    rtField = els.rtFieldSelect.value || rtField; 
    updateRTChart(true); 
    updateTitrationChartLabel(); 
    updateDerivativeChartLabel(); 
    persistSession("rtFieldChange"); 
  }); // V2
  els.addExperimentDataButton.addEventListener("click", () => { 
    if (!titrationMode) {
      startTitrationMode(); 
    } else {
      addTitPoint(); 
    }
    persistSession("titAdd"); 
  });
  
  els.stopExperimentButton.addEventListener("click", () => {
    stopTitrationMode();
    persistSession("titStop");
  });
  
  els.downloadRealTimeDataButton.addEventListener("click", () => {
    const timestamp = stamp();
    downloadXLSX(rt, `tempo_real_${timestamp}.xlsx`, getRTHeaders(), 'Tempo Real');
  });
  els.downloadExperimentDataButton.addEventListener("click", () => {
    const timestamp = stamp();
    downloadXLSX(tit, `titulacao_${timestamp}.xlsx`, getExperimentHeaders(), 'Titulação');
  });
  els.downloadDerivativeDataButton.addEventListener("click", () => {
    const timestamp = stamp();
    downloadXLSX(der, `derivada_${timestamp}.xlsx`, ["averageVolume","derivativeValue"], 'Derivada');
  });
  els.clearDataButton.addEventListener("click", () => { 
    const hasData = rt.length > 0 || tit.length > 0 || der.length > 0;
    
    if (hasData) {
      const confirmed = confirm("⚠️ Tem certeza que deseja limpar todos os dados?\n\nEsta ação removerá:\n• Dados de tempo real (" + rt.length + " pontos)\n• Dados de titulação (" + tit.length + " pontos)\n• Dados de derivada (" + der.length + " pontos)\n\nEsta ação não pode ser desfeita.");
      if (!confirmed) return;
    } else {
      alert("ℹ️ Não há dados para limpar.");
      return;
    }
    
    clearAllData(); 
    persistSession("clear"); 
  });
  document.addEventListener("keydown", (ev) => { if (ev.ctrlKey && ev.code === "Space") { ev.preventDefault(); addTitPoint(); persistSession("titHotkey"); } });

  // Auto-export UI (V2)
  els.btnAutoFolder.addEventListener("click", chooseExportFolder);
  els.btnAutoDisable.addEventListener("click", async () => { fs.dirHandle=null; await idbSet("autoExportDir", null); updateAutoExportUI(); });
  els.btnExportNow.addEventListener("click", async () => {
    if (fs.dirHandle){
      const ok = await exportAllToFolder("manual");
      if (!ok) alert("Falha ao escrever na pasta. Verifique permissões.");
    } else {
      exportAllDownloads("manual");
    }
  });

  // combo de ações de perfil (V1)
  if (els.profileActions) {
    els.profileActions.addEventListener("change", () => {
      const v = els.profileActions.value;
      if (v === "import") {
        if (!els.fileInput.files?.[0]) els.fileInput.click();
        else importJSONProfiles();
      } else if (v === "export") {
        exportJSONProfiles();
      }
      els.profileActions.value = "";
    });
  }
  // quando usuário escolher arquivo, importamos (V1)
  els.fileInput.addEventListener("change", () => {
    if (els.fileInput.files?.[0]) importJSONProfiles();
  });

  // ===== Lifecycle (V2 + logging V1) =====
  document.addEventListener("visibilitychange", () => { 
    if (document.hidden) {
      persistSession("hidden"); 
      console.log("👁️ PÁGINA OCULTA - dados salvos"); // Logging (V1)
    }
  });
  window.addEventListener("pagehide", () => { 
    persistSession("pagehide"); 
    console.log("📄 PÁGINA FECHANDO - dados salvos"); // Logging (V1)
  });
  window.addEventListener("beforeunload", async () => {
    persistSession("beforeunload");
    console.log("🚪 ANTES DE SAIR - exportando dados"); // Logging (V1)
    if (fs.dirHandle){ 
      try{ await exportAllToFolder("autosave"); }catch(e){ console.warn("❌ ERRO auto-export:", e); } 
    } else { 
      try{ exportAllDownloads("autosave"); } catch(e){ console.warn("❌ ERRO auto-download:", e); } 
    }
  });
  
  if (navigator.serial?.addEventListener){
    navigator.serial.addEventListener("disconnect", async () => {
      try{
        persistSession("serialDisconnect");
        console.log("🔌❌ DESCONEXÃO SERIAL DETECTADA"); // Logging (V1)
        if (!(await exportAllToFolder("disconnect"))) exportAllDownloads("disconnect");
      } finally {
        try{ await disconnect(); } catch(e){ console.warn("❌ ERRO disconnect:", e); }
        alert("Conexão serial perdida. Dados auto-salvos.");
      }
    });
  }

  // ===== Inicialização =====
  if (!("serial" in navigator)) els.supportWarning.hidden = false;
  loadProfiles();
  requestPersistentStorage();
  restoreExportFolder();
  restoreSession();
  validateInterval(); // Validação inicial (V1)
  applyTranslations(currentLanguage); // Aplicar idioma salvo ou padrão


  // ===== Conexão (combinado das duas versões) =====
  async function connect() {
    if (!validateInterval()) { // V1
      alert("Corrija o intervalo de tempo antes de conectar.");
      return;
    }

    applyProfileUIFromSelect(); // V2
    if (!currentProfile) return alert("Seleção de instrumento inválida");
    
    try {
      port = await navigator.serial.requestPort();
      await port.open(currentProfile.serial);
      reader = port.readable.getReader();
      connected = true;
      setStatus("Conectado", port.getInfo());
      startReading(currentProfile);
      setUpdateInterval();
      toggleButton(true);
      persistSession("connect"); // V2
      
      // LOG: Conexão estabelecida (V1)
      console.log("🔌 CONEXÃO ESTABELECIDA");
      console.log("📋 Perfil:", currentProfile.name);
      console.log("⚙️ Configuração serial:", currentProfile.serial);
      console.log("🔧 Parser:", currentProfile.parser);
      console.log("⏱️ Intervalo:", formatTime(getCurrentIntervalMs()));
      
    } catch (e) {
      console.error("❌ ERRO DE CONEXÃO:", e); // V1
      alert("Falha ao conectar. Verifique permissões/cabos e tente novamente.");
      setStatus("Erro ao conectar");
    }
  }
  
  async function disconnect() {
    try {
      if (reader) { await reader.cancel().catch(()=>{}); reader.releaseLock(); }
      if (port) await port.close();
    } finally {
      connected = false;
      clearInterval(readTimer);
      clearInterval(updateTimer);
      toggleButton(false);
      setStatus("Desconectado");
      persistSession("disconnect"); // V2
      console.log("🔌 DESCONECTADO"); // V1
    }
  }
  
  function toggleButton(isConn) {
    els.toggleButton.textContent = isConn ? translations[currentLanguage].disconnect : translations[currentLanguage].connect;
    els.toggleButton.classList.toggle("btn-warning", isConn);
    els.toggleButton.classList.toggle("btn-success", !isConn);
  }
  
  function setStatus(text, info) {
    // Traduz automaticamente status conhecidos
    let translatedText = text;
    if (text === "Conectado" || text === "Connected") {
      translatedText = translations[currentLanguage].connected;
    } else if (text === "Desconectado" || text === "Disconnected") {
      translatedText = translations[currentLanguage].disconnected;
    }
    
    els.status.textContent = translatedText;
    if (info) els.portInfo.textContent = `usbVendor=${info.usbVendorId ?? '-'}, usbProduct=${info.usbProductId ?? '-'}`;
    else els.portInfo.textContent = '–';
  }

  // ===== Leitura/Parse (combinado das duas versões) =====
  function startReading(prof) {
    const term = prof.parser?.lineTerminator ?? "\n";
    console.log("📡 INICIANDO LEITURA SERIAL"); // V1
    console.log("🔚 Terminador de linha:", JSON.stringify(term)); // V1
    
    readTimer = setInterval(async () => {
      if (!reader) return;
      try {
        const { value, done } = await reader.read();
        if (done || !value) return;
        
        const rawData = new TextDecoder().decode(value);
        // LOG: Dados brutos recebidos (V1)
        console.log("📥 DADOS BRUTOS:", JSON.stringify(rawData));
        
        buf += rawData;
        let idx;
        while ((idx = buf.indexOf(term)) >= 0) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + term.length);
          if (!line) continue;
          
          // LOG: Linha completa processada (V1)
          console.log("📄 LINHA PROCESSADA:", JSON.stringify(line));
          
          const parsed = parseLine(line, prof);
          if (parsed) {
            last = parsed;
            // LOG: Dados parseados com sucesso (V1)
            console.log("✅ DADOS PARSEADOS:", parsed);
          } else {
            // LOG: Falha no parse (V1)
            console.log("❌ FALHA NO PARSE da linha:", JSON.stringify(line));
          }
        }
      } catch (e) {
        console.error("❌ ERRO DE LEITURA:", e); // V1
        
        // TRATAMENTO ESPECÍFICO PARA DESCONEXÃO DO DISPOSITIVO (V1)
        if (e instanceof DOMException && e.name === 'NetworkError' && e.message.includes('device has been lost')) {
          console.log("🔌❌ DISPOSITIVO USB DESCONECTADO");
          
          // Interrompe a leitura imediatamente
          clearInterval(readTimer);
          
          // Desconecta e limpa o estado
          await disconnect();
          
          // Mostra mensagem específica para o usuário
          alert("Conexão com instrumento perdida");
          
          return; // Sai da função para evitar mais tentativas de leitura
        }
        
        // Para outros tipos de erro, continua tentando
      }
    }, 100);
  }

  function parseLine(line, prof) {
    const delim = prof.parser?.delimiter ?? ",";
    const fields = prof.parser?.fields || ["pH","temperature"]; // V2
    const map = prof.parser?.map || { pH: 0, temperature: 1 }; // V2

    // Sanitize input: remove NULs and other non-printable control characters, normalize spaces
    const cleaned = String(line)
      .replace(/[\x00-\x1F\x7F]+/g, "")   // remove control characters including \x00
      .replace(/\uFEFF/g, "")               // remove BOM if present
      .replace(/\s+/g, " ")                 // collapse whitespace
      .trim();

    const parts = cleaned.split(delim).map((s) => s.trim());

    // LOG: Detalhes do parsing (V1) — sanitized
    console.log("🔍 PARSING - Delimitador:", JSON.stringify(delim));
    console.log("🔍 PARSING - Linha (sanitizada):", cleaned);
    console.log("🔍 PARSING - Partes:", parts);
    console.log("🔍 PARSING - Mapeamento:", map);

    const data = {}; // V2
    // Prefer canonical keys from map (e.g. { pH:0, temperature:1 }) so internal data uses stable keys
    const canonicalKeys = Object.keys(map && typeof map === 'object' ? map : {}).length ? Object.keys(map) : fields.slice();
    for (const key of canonicalKeys){
      // resolve index: prefer explicit map[key], otherwise fall back to position in fields
      let idx = typeof map[key] === 'number' ? map[key] : fields.indexOf(key);
      if (idx === -1) {
        // last resort: try to find a field that contains the canonical name (case-insensitive/diacritics not handled)
        idx = fields.findIndex(f => String(f).toLowerCase().includes(String(key).toLowerCase()));
        if (idx !== -1) console.debug(`🔁 PARSING - fallback fuzzy index for '${key}' -> ${idx}`);
      }
      if (typeof idx === "number" && idx >= 0 && parts[idx] !== undefined){
        const raw = parts[idx];
        // Extract first numeric token (supports decimals and scientific notation)
        const m = String(raw).match(/[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/);
        const num = m ? parseFloat(m[0]) : NaN;
        data[key] = Number.isNaN(num) ? undefined : num;
      }
    }
    
    // Validação (V1)
    const v = prof.parser?.validation?.pH;

    if (data.pH !== undefined && v){
      if (Number.isNaN(data.pH) || (v.min !== undefined && data.pH < v.min) || (v.max !== undefined && data.pH > v.max)) {
        console.log("❌ VALIDAÇÃO FALHOU para pH:", data.pH, "limites:", v); // V1
        return null;
      }
    }
    
    return data;
  }

  // ===== Update data (combinado das duas versões) =====
  function setUpdateInterval() {
    clearInterval(updateTimer);
    const ms = getCurrentIntervalMs(); // V1
    console.log("⏱️ INTERVALO DE ATUALIZAÇÃO:", formatTime(ms)); // V1
    updateTimer = setInterval(pushRealTime, ms);
    pushRealTime();
  }
  
  function pushRealTime() {
    if (!last) return;
    const row = { ...nowFmt(), read: ++readCount };
    const fields = getRTFields(); // V2
    for (const f of fields){ row[f] = last[f]; } // V2
    rt.push(row);
    
    // Se estiver em modo de titulação, coletar dados para análise
    if (titrationMode) {
      const currentTime = Date.now();
      const primaryField = rtField || getPrimaryField();
      
      titrationData.push({
        time: currentTime,
        relativeTime: titrationStartTime ? currentTime - titrationStartTime : 0,
        value: last[primaryField],
        readCount: readCount
      });
      
      // Atualizar gráfico de titulação com dados em tempo real
      updateTitrationChart();
      
      // Análise automática se habilitada
      if (els.autoAnalysisCheckbox.checked && titrationData.length > 10) {
        performRealTimeAnalysis();
      }
    }
    
    renderTable(els.realTimeTableBody, rt, getRTHeaders());
    updateRTChart();
    toggleDownloads();
  }
  
  function updateRTChart(forceRescale=false) {
    if (!charts.rt) return;
    const maxN = Math.max(1, parseInt(els.maxPointsInput.value, 10));
    const slice = rt.slice(-maxN);
    charts.rt.data.datasets[0].data = slice.map((d) => ({ x: d.read, y: d[rtField] })).filter(p=>p.y !== undefined); // V2
    if (forceRescale) applyYAxisLabel(); // V2
    applyYAxisLimits(); // V2
    charts.rt.update();
  }

  // ===== Funções de controle do modo titulação =====
  function startTitrationMode() {
    titrationMode = true;
    titrationData = [];
    titrationStartTime = Date.now();
    
    // Atualizar UI
    els.addExperimentDataButton.textContent = translations[currentLanguage].add;
    els.stopExperimentButton.disabled = false;
    els.analysisPanel.style.display = 'block';
    
    // Resetar análise
    analysisResults = {
      slope: null,
      riseTime: null,
      signalVariation: null,
      status: 'collecting'
    };
    
    updateAnalysisDisplay();
    
    console.log("🧪 MODO TITULAÇÃO INICIADO");
  }
  
  function stopTitrationMode() {
    titrationMode = false;
    
    // Salvar dados coletados na tabela de titulação
    if (titrationData.length > 0) {
      saveTitrationDataToTable();
      performFinalAnalysis();
    }
    
    // Atualizar UI
    els.addExperimentDataButton.textContent = translations[currentLanguage].start;
    els.stopExperimentButton.disabled = true;
    
    analysisResults.status = 'completed';
    updateAnalysisDisplay();
    
    console.log("🧪 MODO TITULAÇÃO PARADO", {
      pontosColetados: titrationData.length,
      tempoTotal: titrationData.length > 0 ? (titrationData[titrationData.length-1].relativeTime / 1000).toFixed(2) + 's' : '0s',
      pontosSalvosNaTabela: titrationData.length
    });
  }
  
  function updateTitrationChart() {
    if (!charts.tit || titrationData.length === 0) return;
    
    // Usar dados em tempo real durante a coleta
    const chartData = titrationData.map(d => ({
      x: d.relativeTime / 1000, // converter para segundos
      y: d.value
    })).filter(p => p.y !== undefined);
    
    charts.tit.data.datasets[0].data = chartData;
    
    // Atualizar labels do eixo
    charts.tit.options.scales.x.title.text = "Tempo (s)";
    const selectedField = rtField || getPrimaryField();
    const unit = (currentProfile?.units && currentProfile.units[selectedField]) ? ` (${currentProfile.units[selectedField]})` : "";
    charts.tit.options.scales.y.title.text = `${selectedField}${unit}`;
    
    charts.tit.update('none');
  }
  
  function performRealTimeAnalysis() {
    if (titrationData.length < 30) return; // necessário mínimo de pontos para análise robusta
    
    const values = titrationData.map(d => d.value).filter(v => v !== undefined && !isNaN(v));
    const times = titrationData.map(d => d.relativeTime).slice(0, values.length);
    
    if (values.length < 30) return;
    
    const totalDuration = times[times.length - 1] - times[0];
    
    // Análise preliminar em tempo real (menos rigorosa)
    const quickAnalysis = analyzeSignalWindowed(values, times, totalDuration);
    
    if (quickAnalysis && quickAnalysis.status !== 'no_significant_change') {
      analysisResults = {
        slope: quickAnalysis.slope,
        riseTime: quickAnalysis.riseTime,
        signalVariation: quickAnalysis.signalVariation,
        correlation: quickAnalysis.correlation,
        status: 'analyzing'
      };
      
      updateAnalysisDisplay();
      
      console.log(`🔄 ANÁLISE TEMPO REAL: ${values.length} pontos, duração=${(totalDuration/1000).toFixed(1)}s`);
    }
  }
  
  function performFinalAnalysis() {
    if (titrationData.length < 20) {
      analysisResults.status = 'insufficient_data';
      updateAnalysisDisplay();
      return;
    }
    
    const values = titrationData.map(d => d.value).filter(v => v !== undefined && !isNaN(v));
    const times = titrationData.map(d => d.relativeTime).slice(0, values.length);
    
    const totalDuration = times[times.length - 1] - times[0];
    
    console.log(`🎯 INICIANDO ANÁLISE FINAL: ${values.length} pontos, duração total=${(totalDuration/1000).toFixed(1)}s`);
    
    const analysis = analyzeSignalWindowed(values, times, totalDuration);
    
    if (analysis) {
      analysisResults = {
        slope: analysis.slope,
        riseTime: analysis.riseTime,
        signalVariation: analysis.signalVariation,
        correlation: analysis.correlation || 'N/A',
        status: analysis.status === 'no_significant_change' ? 'stable' : 'completed',
        windowCount: analysis.windowAnalysis ? analysis.windowAnalysis.length : 0
      };
      
      // Log detalhado da análise
      console.log("📊 ANÁLISE FINAL COMPLETA:", {
        ...analysisResults,
        totalDuration: (totalDuration/1000).toFixed(1) + 's',
        dataPoints: values.length,
        windowsAnalyzed: analysis.windowAnalysis ? analysis.windowAnalysis.length : 0
      });
      
      if (analysis.windowAnalysis) {
        console.log("🔍 RESUMO DAS JANELAS:", analysis.windowAnalysis.map(w => ({
          centro: (w.centerTime/1000).toFixed(1) + 's',
          inclinacao: w.slope.toFixed(6),
          correlacao: w.correlation.toFixed(3)
        })));
      }
      
    } else {
      analysisResults.status = 'analysis_failed';
      console.log("❌ FALHA NA ANÁLISE FINAL");
    }
    
    updateAnalysisDisplay();
  }
  
  // Função para salvar dados de titulação coletados na tabela
  function saveTitrationDataToTable() {
    if (!titrationData || titrationData.length === 0) return;
    
    console.log(`💾 SALVANDO ${titrationData.length} PONTOS NA TABELA DE TITULAÇÃO`);
    
    const fields = getRTFields();
    let savedCount = 0;
    
    titrationData.forEach((dataPoint, index) => {
      if (dataPoint.value !== undefined && !isNaN(dataPoint.value)) {
        // Criar registro para tabela de titulação
        const titrationRecord = {
          time: new Date(titrationStartTime + dataPoint.relativeTime).toLocaleTimeString(),
          date: new Date(titrationStartTime + dataPoint.relativeTime).toLocaleDateString(),
          read: ++titCount,
          relativeTimeSeconds: (dataPoint.relativeTime / 1000).toFixed(2)
        };
        
        // Adicionar todos os campos do perfil atual
        fields.forEach(field => {
          if (field === rtField || getPrimaryField()) {
            titrationRecord[field] = dataPoint.value;
          } else {
            // Para outros campos, usar último valor conhecido ou undefined
            titrationRecord[field] = last ? last[field] : undefined;
          }
        });
        
        // Adicionar à tabela de titulação
        tit.push(titrationRecord);
        savedCount++;
      }
    });
    
    // Renderizar tabela atualizada
    renderTable(els.experimentTableBody, tit, getExperimentHeaders());
    
    // Atualizar gráfico de titulação com todos os pontos
    if (charts.tit) {
      const primaryField = rtField || getPrimaryField();
      charts.tit.data.datasets[0].data = tit.map((r) => ({ 
        x: parseFloat(r.relativeTimeSeconds) || r.volume, // usar tempo relativo se disponível
        y: r[primaryField] 
      })).filter(p => p.y !== undefined);
      
      // Atualizar label do eixo X para mostrar tempo em vez de volume
      charts.tit.options.scales.x.title.text = "Tempo (s)";
      charts.tit.update();
    }
    
    // Atualizar derivada baseada nos novos dados
    updateDerivative();
    
    console.log(`✅ ${savedCount} PONTOS SALVOS NA TABELA DE TITULAÇÃO`);
    
    // Habilitar download se há dados
    toggleDownloads();
  }
  
  function updateAnalysisDisplay() {
    if (!els.analysisPanel) return;
    
    els.slopeValue.textContent = analysisResults.slope || '--';
    els.riseTimeValue.textContent = analysisResults.riseTime ? analysisResults.riseTime + ' s' : '--';
    
    // Mostrar variação do sinal com correlação se disponível
    let signalText = analysisResults.signalVariation || '--';
    if (analysisResults.correlation && analysisResults.correlation !== 'N/A') {
      signalText += ` (r²=${analysisResults.correlation})`;
    }
    els.signalVariationValue.textContent = signalText;
    
    let statusText = '--';
    switch (analysisResults.status) {
      case 'collecting':
        statusText = translations[currentLanguage].collecting;
        break;
      case 'analyzing':
        statusText = translations[currentLanguage].analyzing;
        break;
      case 'completed':
        statusText = translations[currentLanguage].completed;
        break;
      case 'stable':
        statusText = translations[currentLanguage].stable;
        break;
      case 'insufficient_data':
        statusText = 'Dados insuficientes';
        break;
      case 'analysis_failed':
        statusText = 'Falha na análise';
        break;
      case 'no_significant_change':
        statusText = 'Sinal estável';
        break;
    }
    
    els.analysisStatus.textContent = statusText;
    
    // Adicionar informações de debug no console quando em desenvolvimento
    if (analysisResults.windowCount) {
      console.log(`📊 Display atualizado: ${analysisResults.windowCount} janelas analisadas`);
    }
  }
  
  // ===== Titulação / Derivada (combinado das duas versões) =====
  function addTitPoint() {
    if (!last) return;
    
    // Se estiver em modo de titulação em tempo real, não adicionar pontos manuais
    if (titrationMode) {
      console.log("⚠️ Modo titulação em tempo real ativo - use Stop para finalizar");
      return;
    }
    
    let row;
    
    // Criar ponto manual sem volume
    row = { ...last, ...nowFmt(), read: ++titCount };
    
    if (tit.length === 0) {
      els.addExperimentDataButton.textContent = translations[currentLanguage].add;
    }
    
    tit.push(row);
    renderTable(els.experimentTableBody, tit, getExperimentHeaders());
    
    if (charts.tit) { 
      const selectedField = rtField || getPrimaryField();
      // Separar dados de tempo real dos dados manuais para o gráfico
      const manualData = tit.filter(r => r.relativeTimeSeconds === undefined);
      const timeData = tit.filter(r => r.relativeTimeSeconds !== undefined);
      
      if (manualData.length > 0) {
        // Se há dados manuais, usar número da leitura no eixo X
        charts.tit.data.datasets[0].data = manualData.map((r) => ({ x: r.read, y: r[selectedField] }));
        charts.tit.options.scales.x.title.text = "Leitura";
      } else if (timeData.length > 0) {
        // Se só há dados de tempo real, manter tempo no eixo X
        charts.tit.data.datasets[0].data = timeData.map((r) => ({ x: parseFloat(r.relativeTimeSeconds), y: r[selectedField] }));
        charts.tit.options.scales.x.title.text = "Tempo (s)";
      }
      
      charts.tit.update(); 
    }
    updateDerivative();
    beep(); // V1
    toggleDownloads();
    
    // LOG: Novo ponto de titulação (V1)
    console.log("🧪 NOVO PONTO TITULAÇÃO MANUAL:", row);
  }
  
  function updateDerivative() {
    der = [];
    const selectedField = rtField || getPrimaryField();
    
    // Filtrar apenas dados com valores válidos
    const validTitData = tit.filter(point => 
      point[selectedField] !== undefined && 
      !isNaN(point[selectedField])
    );
    
    if (validTitData.length < 2) return;
    
    for (let i = 1; i < validTitData.length; i++) {
      let x1, x2, y1, y2;
      
      // Usar tempo relativo se disponível, senão usar número da leitura
      if (validTitData[i - 1].relativeTimeSeconds !== undefined && validTitData[i].relativeTimeSeconds !== undefined) {
        x1 = parseFloat(validTitData[i - 1].relativeTimeSeconds);
        x2 = parseFloat(validTitData[i].relativeTimeSeconds);
      } else {
        x1 = validTitData[i - 1].read;
        x2 = validTitData[i].read;
      }
      
      y1 = validTitData[i - 1][selectedField];
      y2 = validTitData[i][selectedField];
      
      const dx = x2 - x1;
      if (dx === 0 || y1 === undefined || y2 === undefined) continue;
      
      const avgX = (x1 + x2) / 2;
      let dYdX = (y2 - y1) / dx;
      
      // Se usando tempo, não multiplicar por 1000
      if (validTitData[i - 1].relativeTimeSeconds === undefined) {
        dYdX *= 1000; // ×10^3 apenas para volume (V1)
      }
      
      der.push({ 
        averageVolume: Number(avgX.toFixed(validTitData[i - 1].relativeTimeSeconds !== undefined ? 2 : 1)), 
        derivativeValue: Number(dYdX.toFixed(4)) 
      });
    }
    
    if (charts.der) { 
      charts.der.data.datasets[0].data = der.map((r) => ({ x: r.averageVolume, y: r.derivativeValue })); 
      
      // Atualizar label do eixo X baseado no tipo de dados
      const hasTimeData = tit.some(r => r.relativeTimeSeconds !== undefined);
      charts.der.options.scales.x.title.text = hasTimeData ? "Tempo médio (s)" : "Leitura média";
      
      charts.der.update('none'); // Update sem animação para evitar problemas (V1)
    }
  }

  // ===== Tabelas / UI =====
  function renderTable(tbody, data, fields) {
    tbody.innerHTML = data.map((row) => `<tr>${fields.map((f) => `<td>${row[f] ?? ""}</td>`).join("")}</tr>`).join("");
    const wrapper = tbody.closest('.scrollable-table');
    if (wrapper) wrapper.scrollTop = wrapper.scrollHeight;
  }
  
  function toggleDownloads() {
    els.downloadRealTimeDataButton.disabled = rt.length === 0;
    els.downloadExperimentDataButton.disabled = tit.length === 0;
    els.downloadDerivativeDataButton.disabled = der.length === 0;
  }
  
  function clearAllData() {
    rt = []; tit = []; der = []; readCount = 0; titCount = 0;
    
    // Limpar dados de titulação em tempo real
    titrationData = [];
    titrationMode = false;
    titrationStartTime = null;
    
    // Resetar análise
    analysisResults = {
      slope: null,
      riseTime: null,
      signalVariation: null,
      status: 'waiting'
    };
    
    // Esconder painel de análise
    if (els.analysisPanel) {
      els.analysisPanel.style.display = 'none';
    }
    
    // Resetar botões
    if (els.addExperimentDataButton) {
      els.addExperimentDataButton.textContent = translations[currentLanguage].start;
    }
    if (els.stopExperimentButton) {
      els.stopExperimentButton.disabled = true;
    }
    
    renderTable(els.realTimeTableBody, rt, []);
    renderTable(els.experimentTableBody, tit, []);
    [charts.rt, charts.tit, charts.der].forEach((c) => { if (!c) return; c.data.datasets[0].data = []; c.update(); });
    
    // Re-renderizar cabeçalhos
    renderRTHeaders();
    renderExperimentHeaders();
    
    toggleDownloads();
    console.log("🗑️ DADOS LIMPOS - incluindo dados de titulação em tempo real"); // V1
  }

  // ===== Import/Export de perfis JSON (da Versão 1) =====
  function validateProfileObject(obj) {
    // Aceita {name, serial, parser} ou {instruments:[...]}
    const asList = Array.isArray(obj?.instruments) ? obj.instruments : (Array.isArray(obj) ? obj : [obj]);
    const valid = [];
    for (const p of asList) {
      if (!p || typeof p.name !== 'string' || !p.serial) continue;
      const serial = p.serial;
      if (typeof serial.baudRate !== 'number') continue;
      valid.push({
        name: p.name,
        serial: {
          baudRate: serial.baudRate,
          dataBits: serial.dataBits ?? 8,
          stopBits: serial.stopBits ?? 1,
          parity: serial.parity ?? 'none',
        },
        parser: {
          delimiter: p.parser?.delimiter ?? ',',
          lineTerminator: p.parser?.lineTerminator ?? '\n',
          fields: p.parser?.fields ?? ['pH','temperature'],
          map: p.parser?.map ?? { pH: 0, temperature: 1 },
          validation: p.parser?.validation ?? { pH: { min: 0, max: 14 } },
        },
        units: p.units ?? {},
        timing: p.timing ?? { minInterval: 100 }, // Adiciona timing se não existir (V1)
      });
    }
    return valid;
  }
  
  async function importJSONProfiles() {
    const f = els.fileInput.files?.[0];
    if (!f) { alert('Selecione um arquivo .json'); return; }
    try {
      const text = await f.text();
      const json = JSON.parse(text);
      const list = validateProfileObject(json);
      if (list.length === 0) return alert('JSON inválido para perfis de instrumento.');
      profiles = profiles.concat(list);
      renderProfileOptions();
      saveProfiles();
      alert(`${list.length} perfil(is) importado(s).`);
      applyProfileUIFromSelect(); // V2
      console.log("📥 PERFIS IMPORTADOS:", list.length); // V1
    } catch (e) {
      console.error("❌ ERRO importJSONProfiles:", e); // V1
      alert('Falha ao importar JSON.');
    } finally {
      // limpa o input para permitir reimportar o mesmo arquivo
      els.fileInput.value = '';
    }
  }
  
  function exportJSONProfiles() {
    const payload = { version: 1, instruments: profiles };
    downloadJSON(payload, 'instrument_profiles.json');
    console.log("📤 PERFIS EXPORTADOS"); // V1
  }
});

