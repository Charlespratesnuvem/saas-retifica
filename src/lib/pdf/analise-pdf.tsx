import "server-only";
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { agruparMedicoes, type DadosAnalise } from "@/lib/analise";
import { dataBr, numeroOs } from "@/lib/os";
import { formatarDocumento, formatarPlaca } from "@/lib/validation/clientes";
import { medida as num } from "@/lib/validation/analise";

export type EmpresaPdf = {
  nome_fantasia: string;
  razao_social: string | null;
  cnpj: string | null;
  telefone: string | null;
  email: string | null;
  cidade: string | null;
  uf: string | null;
};

const s = StyleSheet.create({
  pagina: { padding: 36, paddingBottom: 54, fontSize: 9, fontFamily: "Helvetica", color: "#111" },
  cabecalho: { flexDirection: "row", justifyContent: "space-between", borderBottom: "1pt solid #111", paddingBottom: 8 },
  empresa: { fontSize: 12, fontFamily: "Helvetica-Bold" },
  cinza: { color: "#555" },
  titulo: { fontSize: 14, fontFamily: "Helvetica-Bold", marginTop: 14, marginBottom: 2 },
  blocos: { flexDirection: "row", gap: 12, marginTop: 10 },
  bloco: { flex: 1, border: "0.5pt solid #bbb", padding: 6, borderRadius: 2 },
  rotulo: { fontSize: 7, color: "#555", textTransform: "uppercase", marginBottom: 2 },
  secao: { fontSize: 10, fontFamily: "Helvetica-Bold", marginTop: 14, marginBottom: 4 },
  tabela: { border: "0.5pt solid #bbb" },
  linha: { flexDirection: "row", borderTop: "0.5pt solid #ddd" },
  linhaCab: { flexDirection: "row", backgroundColor: "#f0f0f0" },
  cel: { flex: 1, padding: 3, textAlign: "right" },
  celEsq: { width: 40, padding: 3 },
  fora: { color: "#b00020", fontFamily: "Helvetica-Bold" },
  dentro: { color: "#1b5e20" },
  texto: { lineHeight: 1.4 },
  assinatura: { marginTop: 36, flexDirection: "row", justifyContent: "flex-end" },
  linhaAssinatura: { width: 220, borderTop: "0.5pt solid #111", paddingTop: 3, textAlign: "center" },
  rodape: { position: "absolute", bottom: 24, left: 36, right: 36, flexDirection: "row", justifyContent: "space-between", fontSize: 7, color: "#777" },
});

function DocumentoAnalise({ dados, empresa }: { dados: NonNullable<DadosAnalise>; empresa: EmpresaPdf }) {
  const { os, cliente, motor, analise, tolerancias, medicoes, tecnico } = dados;
  const grupos = agruparMedicoes(tolerancias, medicoes);
  const nomeMotor = motor.modelos_motor
    ? `${motor.modelos_motor.fabricante} ${motor.modelos_motor.modelo}`
    : (motor.descricao ?? "Motor");
  const foras = medicoes.filter((m) => m.resultado === "fora").length;

  return (
    <Document title={`Análise Dimensional e Diagnóstico - ${numeroOs(os.numero)}`} author={empresa.nome_fantasia}>
      <Page size="A4" style={s.pagina}>
        <View style={s.cabecalho} fixed>
          <View>
            <Text style={s.empresa}>{empresa.nome_fantasia}</Text>
            {empresa.razao_social ? <Text style={s.cinza}>{empresa.razao_social}</Text> : null}
            <Text style={s.cinza}>
              {[empresa.cnpj && `CNPJ ${formatarDocumento(empresa.cnpj)}`, empresa.telefone, empresa.email]
                .filter(Boolean)
                .join(" · ")}
            </Text>
            {empresa.cidade ? <Text style={s.cinza}>{`${empresa.cidade}${empresa.uf ? `/${empresa.uf}` : ""}`}</Text> : null}
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={{ fontSize: 11, fontFamily: "Helvetica-Bold" }}>{numeroOs(os.numero)}</Text>
            <Text style={s.cinza}>Entrada {dataBr(os.data_entrada)}</Text>
          </View>
        </View>

        <Text style={s.titulo}>Análise Dimensional e Diagnóstico</Text>
        <Text style={s.cinza}>
          {analise?.concluida_em ? `Concluída em ${dataBr(analise.concluida_em, true)}` : "Em andamento"}
          {tecnico ? ` · Técnico responsável: ${tecnico}` : ""}
        </Text>

        <View style={s.blocos}>
          <View style={s.bloco}>
            <Text style={s.rotulo}>Cliente</Text>
            <Text>{cliente.nome}</Text>
            <Text style={s.cinza}>{formatarDocumento(cliente.cpf_cnpj)}</Text>
          </View>
          <View style={s.bloco}>
            <Text style={s.rotulo}>Motor</Text>
            <Text>{nomeMotor}</Text>
            <Text style={s.cinza}>
              {[
                motor.numero_motor && `Nº ${motor.numero_motor}`,
                motor.numero_serie && `Série ${motor.numero_serie}`,
                motor.placa && `Placa ${formatarPlaca(motor.placa)}`,
                os.km_motor !== null && `${Number(os.km_motor).toLocaleString("pt-BR")} km`,
              ]
                .filter(Boolean)
                .join(" · ") || "-"}
            </Text>
          </View>
        </View>

        <Text style={s.secao}>
          Medições ({medicoes.length} {medicoes.length === 1 ? "leitura" : "leituras"}
          {foras ? `, ${foras} fora da tolerância` : ", todas dentro da tolerância ou sem limite"})
        </Text>
        {grupos.length === 0 ? <Text style={s.cinza}>Nenhuma medição registrada.</Text> : null}
        {grupos.map((g) => {
          const diametro = g.tipo === "diametro";
          const ref = g.itens[0];
          const limites = [
            ref.valor_nominal !== null && `nominal ${num(ref.valor_nominal)}`,
            ref.minimo !== null && `mín. ${num(ref.minimo)}`,
            ref.maximo !== null && `máx. ${num(ref.maximo)}`,
            ref.max_ovalizacao !== null && `ovalização máx. ${num(ref.max_ovalizacao)}`,
            ref.max_conicidade !== null && `conicidade máx. ${num(ref.max_conicidade)}`,
          ].filter(Boolean);
          return (
            <View key={g.titulo} wrap={false} style={{ marginBottom: 8 }}>
              <Text style={{ fontFamily: "Helvetica-Bold", marginBottom: 2 }}>
                {g.titulo} <Text style={s.cinza}>({g.unidade}{limites.length ? `; ${limites.join(", ")}` : ""})</Text>
              </Text>
              <View style={s.tabela}>
                <View style={s.linhaCab}>
                  <Text style={s.celEsq}>Pos.</Text>
                  {(diametro ? ["Topo X", "Topo Y", "Base X", "Base Y", "Ovaliz.", "Conic."] : ["Leitura"]).map((c) => (
                    <Text key={c} style={s.cel}>
                      {c}
                    </Text>
                  ))}
                  <Text style={s.cel}>Resultado</Text>
                </View>
                {g.itens.map((m) => (
                  <View key={m.id} style={s.linha}>
                    <Text style={s.celEsq}>{m.posicao}</Text>
                    {m.leituras.map((l, i) => (
                      <Text key={i} style={s.cel}>
                        {num(l)}
                      </Text>
                    ))}
                    {diametro ? (
                      <>
                        <Text style={s.cel}>{num(m.ovalizacao)}</Text>
                        <Text style={s.cel}>{num(m.conicidade)}</Text>
                      </>
                    ) : null}
                    <Text style={[s.cel, m.resultado === "fora" ? s.fora : m.resultado === "dentro" ? s.dentro : s.cinza]}>
                      {m.resultado === "fora" ? "Fora" : m.resultado === "dentro" ? "Dentro" : "Sem limite"}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          );
        })}

        <Text style={s.secao}>Diagnóstico</Text>
        <Text style={s.texto}>{analise?.diagnostico || "-"}</Text>

        <Text style={s.secao}>Serviços recomendados</Text>
        <Text style={s.texto}>{analise?.recomendacoes || "-"}</Text>

        <View style={s.assinatura} wrap={false}>
          <Text style={s.linhaAssinatura}>{tecnico ?? "Técnico responsável"}</Text>
        </View>

        <View style={s.rodape} fixed>
          <Text>
            {empresa.nome_fantasia} · {numeroOs(os.numero)} · Análise Dimensional e Diagnóstico
          </Text>
          <Text render={({ pageNumber, totalPages }) => `Página ${pageNumber} de ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

export async function gerarPdfAnalise(dados: NonNullable<DadosAnalise>, empresa: EmpresaPdf) {
  return renderToBuffer(<DocumentoAnalise dados={dados} empresa={empresa} />);
}
