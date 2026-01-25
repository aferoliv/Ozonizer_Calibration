#include <Wire.h>
#include <Adafruit_AS7341.h>

Adafruit_AS7341 as7341;

unsigned long t0 = 0;

void setup() {
  Serial.begin(115200);
  // Em placas tipo Leonardo/Micro isso é útil.
  while (!Serial) {
    delay(1);
  }

  if (!as7341.begin()) {
    Serial.println("AS7341 não encontrado, verifique ligações/I2C.");
    while (1) {
      delay(10);
    }
  }

  // Configuração básica de integração / ganho
  as7341.setATIME(100);      // tempo base de integração
  as7341.setASTEP(999);      // ASTEP → integrações mais longas
  as7341.setGain(AS7341_GAIN_32X); // ganho médio (ajuste depois se precisar)

  t0 = millis();
}

void loop() {
  // Leitura BLOQUEANTE de todos os canais (mais simples e estável)
  if (!as7341.readAllChannels()) {
    // Em caso de falha, apenas sai da função e tenta de novo no próximo loop
    // Serial.println("Erro ao ler canais do AS7341");
    return;
  }

  // Nomes de canais compatíveis com a versão atual da biblioteca
  uint16_t f1   = as7341.getChannel(AS7341_CHANNEL_415nm_F1);
  uint16_t f2   = as7341.getChannel(AS7341_CHANNEL_445nm_F2);
  uint16_t f3   = as7341.getChannel(AS7341_CHANNEL_480nm_F3);
  uint16_t f4   = as7341.getChannel(AS7341_CHANNEL_515nm_F4);
  uint16_t f5   = as7341.getChannel(AS7341_CHANNEL_555nm_F5);
  uint16_t f6   = as7341.getChannel(AS7341_CHANNEL_590nm_F6);
  uint16_t f7   = as7341.getChannel(AS7341_CHANNEL_630nm_F7);
  uint16_t f8   = as7341.getChannel(AS7341_CHANNEL_680nm_F8);
  uint16_t clear = as7341.getChannel(AS7341_CHANNEL_CLEAR);
  uint16_t nir   = as7341.getChannel(AS7341_CHANNEL_NIR);

  unsigned long ms = millis() - t0;

  // Formato EXATAMENTE como o JSON da página especifica:
  // ms,F1_415,F2_445,F3_480,F4_515,F5_555,F6_590,F7_630,F8_680,CLEAR,NIR
  Serial.print(ms);   Serial.print(",");
  Serial.print(f1);   Serial.print(",");
  Serial.print(f2);   Serial.print(",");
  Serial.print(f3);   Serial.print(",");
  Serial.print(f4);   Serial.print(",");
  Serial.print(f5);   Serial.print(",");
  Serial.print(f6);   Serial.print(",");
  Serial.print(f7);   Serial.print(",");
  Serial.print(f8);   Serial.print(",");
  Serial.print(clear); Serial.print(",");
  Serial.print(nir);
  Serial.println();

  // Intervalo mínimo de 10 ms conforme o "timing.minInterval"
  delay(10);
}
