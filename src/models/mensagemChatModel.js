const pool = require('../config/database');

let colunasChatVerificadas = false;

async function garantirColunasChat() {
  if (colunasChatVerificadas) return;
  try {
    await pool.query(`ALTER TABLE mensagens_chat ADD COLUMN IF NOT EXISTS lida BOOLEAN DEFAULT FALSE;`);
    await pool.query(`ALTER TABLE mensagens_chat ADD COLUMN IF NOT EXISTS anexo_imagem TEXT;`);
    await pool.query(`ALTER TABLE mensagens_chat ADD COLUMN IF NOT EXISTS id_costureira INTEGER;`);

    // Migração segura para mensagens antigas que ainda não tinham id_costureira
    await pool.query(`
      UPDATE mensagens_chat m
      SET id_costureira = COALESCE(
        (m.dados_proposta::jsonb->>'idCostureira')::int,
        (SELECT os.id_costureira FROM ordens_servico os WHERE os.id_pedido = m.id_pedido LIMIT 1),
        (SELECT m2.id_remetente FROM mensagens_chat m2 JOIN pedidos p2 ON m2.id_pedido = p2.id_pedido WHERE m2.id_pedido = m.id_pedido AND m2.id_remetente != p2.id_cliente LIMIT 1)
      )
      WHERE m.id_costureira IS NULL;
    `);

    await pool.query(`CREATE INDEX IF NOT EXISTS idx_mensagens_chat_pedido_cost_data ON mensagens_chat (id_pedido, id_costureira, data_hora_envio DESC);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_mensagens_chat_nao_lidas ON mensagens_chat (id_pedido, id_costureira, id_remetente) WHERE COALESCE(lida, false) = false;`);
    colunasChatVerificadas = true;
  } catch (err) {
    console.error('Erro ao verificar colunas de mensagens_chat:', err);
  }
}

class MensagemChatModel {
  static async criar({
    id_pedido,
    id_remetente,
    id_costureira,
    conteudo,
    tipo_mensagem,
    dados_proposta,
    valor_proposta,
    prazo_proposta,
    valor_entrada,
    anexo_imagem
  }) {
    await garantirColunasChat();
    const query = `
      INSERT INTO mensagens_chat (
        id_pedido, id_remetente, id_costureira, conteudo, tipo_mensagem, dados_proposta,
        valor_proposta, prazo_proposta, valor_entrada, anexo_imagem, data_hora_envio, lida
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW(), false)
      RETURNING *;
    `;
    const dadosJson = dados_proposta
      ? (typeof dados_proposta === 'string' ? dados_proposta : JSON.stringify(dados_proposta))
      : null;

    const result = await pool.query(query, [
      id_pedido,
      id_remetente,
      id_costureira || null,
      conteudo || (anexo_imagem ? '📷 Foto enviada' : ''),
      tipo_mensagem || (anexo_imagem ? 'imagem' : 'texto'),
      dadosJson,
      valor_proposta || null,
      prazo_proposta || null,
      valor_entrada || 0,
      anexo_imagem || null
    ]);
    return result.rows[0];
  }

  static async listarPorPedido(id_pedido, id_costureira = null) {
    await garantirColunasChat();
    const params = [id_pedido];
    let filtroCostureira = '';

    if (id_costureira) {
      params.push(Number(id_costureira));
      filtroCostureira = `AND (m.id_costureira = $2 OR m.id_remetente = $2)`;
    }

    const query = `
      SELECT m.id_mensagem AS id, m.id_mensagem, m.id_pedido AS "idPedido", m.id_pedido, 
             m.id_remetente AS "idRemetente", m.id_remetente, m.id_costureira, u.nome AS "remetente_nome", 
             u.nome AS "nomeRemetente", u.nome AS nome_remetente, u.foto_perfil AS "fotoRemetente",
             (u.senha = 'CONTA_EXCLUIDA') AS "remetenteExcluido",
             m.conteudo, m.tipo_mensagem, m.dados_proposta, m.anexo_imagem,
             m.valor_proposta AS "valorProposta",
             m.prazo_proposta AS "prazoProposta", m.valor_entrada AS "valorEntrada",
             m.data_hora_envio AS "dataHoraEnvio",
             COALESCE(m.lida, false) AS lida
      FROM mensagens_chat m 
      JOIN usuarios u ON m.id_remetente = u.id_usuario
      WHERE m.id_pedido = $1
        ${filtroCostureira}
      ORDER BY m.data_hora_envio ASC;
    `;
    const result = await pool.query(query, params);
    return result.rows;
  }

  static async marcarComoLidas(id_pedido, id_usuario_leitor, id_costureira = null) {
    if (!id_pedido || !id_usuario_leitor) return;
    await garantirColunasChat();
    const params = [id_pedido, id_usuario_leitor];
    let filtroCost = '';

    if (id_costureira) {
      params.push(Number(id_costureira));
      filtroCost = `AND (id_costureira = $3 OR id_remetente = $3)`;
    }

    await pool.query(
      `UPDATE mensagens_chat
       SET lida = true
       WHERE id_pedido = $1
         AND id_remetente != $2
         ${filtroCost}
         AND COALESCE(lida, false) = false;`,
      params
    );
  }

  static async buscarConversasUsuario(idUsuario) {
    await garantirColunasChat();
    const query = `
      WITH salas AS (
        SELECT DISTINCT m.id_pedido,
               COALESCE(m.id_costureira, os.id_costureira) AS id_costureira
        FROM mensagens_chat m
        LEFT JOIN ordens_servico os ON os.id_pedido = m.id_pedido
        WHERE COALESCE(m.id_costureira, os.id_costureira) IS NOT NULL
      )
      SELECT p.id_pedido AS "idPedido", p.id_pedido AS id, p.descricao, 
             CASE 
               WHEN os.id_ordem_servico IS NOT NULL AND os.id_costureira != s.id_costureira THEN 'Fechado com outra profissional'
               ELSE COALESCE(os.status_kanban, p.status_pedido)
             END AS status,
             p.prazo_desejado AS "prazoDesejado",
             cli.id_usuario AS "clienteId", cli.nome AS "clienteNome", (cli.senha = 'CONTA_EXCLUIDA') AS "clienteExcluido",
             cost.id_usuario AS "costureiraId", cost.nome AS "costureiraNome", (COALESCE(cost.senha, '') = 'CONTA_EXCLUIDA') AS "costureiraExcluida",
             ult.conteudo AS "ultimaMensagem",
             ult.data_hora_envio AS "dataUltimaAtividade",
             COALESCE(nl.qtd, 0)::int AS "naoLidas"
      FROM salas s
      JOIN pedidos p ON s.id_pedido = p.id_pedido
      JOIN usuarios cli ON p.id_cliente = cli.id_usuario
      JOIN usuarios cost ON s.id_costureira = cost.id_usuario
      LEFT JOIN ordens_servico os ON os.id_pedido = p.id_pedido
      JOIN LATERAL (
        SELECT conteudo, data_hora_envio
        FROM mensagens_chat
        WHERE id_pedido = p.id_pedido
          AND (id_costureira = s.id_costureira OR id_remetente = s.id_costureira)
        ORDER BY data_hora_envio DESC
        LIMIT 1
      ) ult ON true
      LEFT JOIN LATERAL (
        SELECT COUNT(*) AS qtd
        FROM mensagens_chat
        WHERE id_pedido = p.id_pedido
          AND (id_costureira = s.id_costureira OR id_remetente = s.id_costureira)
          AND id_remetente != $1
          AND COALESCE(lida, false) = false
      ) nl ON true
      WHERE p.id_cliente = $1
         OR s.id_costureira = $1
      ORDER BY ult.data_hora_envio DESC;
    `;
    const result = await pool.query(query, [idUsuario]);
    return result.rows;
  }
}

module.exports = MensagemChatModel;