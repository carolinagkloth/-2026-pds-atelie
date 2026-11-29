const pool = require('../config/database');
const MensagemChatModel = require('../models/mensagemChatModel');
const PedidoModel = require('../models/pedidoModel');
const notificacaoModel = require('../models/notificacaoModel');
const { dispararNotificacao } = require('../services/notificacaoService');

class MensagemChatController {
  static async enviar(req, res, next) {
    try {
      const {
        id_pedido,
        conteudo,
        tipo_mensagem,
        dados_proposta,
        valor_proposta,
        prazo_proposta,
        valor_entrada,
        anexo_imagem
      } = req.body;
      const id_remetente = req.body.id_remetente || req.usuarioId || (req.usuario && req.usuario.id);

      if (!id_remetente) {
        return res.status(401).json({ error: 'Não foi possível identificar o usuário remetente.' });
      }

      if (!id_pedido || (!conteudo && !anexo_imagem)) {
        return res.status(400).json({ error: 'Informe uma mensagem ou anexe uma foto.' });
      }

      const pedido = await PedidoModel.buscarPorId(id_pedido);
      if (!pedido) {
        return res.status(404).json({ error: 'Pedido não encontrado.' });
      }

      const idCliente = Number(pedido.id_cliente);
      const idCostureiraSala = Number(
        req.body.id_costureira ||
        (Number(id_remetente) !== idCliente ? id_remetente : null)
      );

      if (!idCostureiraSala) {
        return res.status(400).json({ error: 'Não foi possível identificar a costureira desta conversa.' });
      }

      // Verifica se o pedido já possui contrato/OS fechado com outra costureira
      const osRes = await pool.query(
        `SELECT id_costureira, status_kanban
         FROM ordens_servico
         WHERE id_pedido = $1 AND id_costureira IS NOT NULL
         LIMIT 1;`,
        [id_pedido]
      );

      const osAtiva = osRes.rows[0];
      if (osAtiva && Number(osAtiva.id_costureira) !== idCostureiraSala) {
        const msgBloqueio = 'Este pedido já teve orçamento aprovado e contrato fechado com outra costureira.';
        return res.status(403).json({ error: msgBloqueio, erro: msgBloqueio });
      }

      // Regra de negócio 1: só permite enviar um novo orçamento se o anterior foi recusado
      if (tipo_mensagem === 'proposta') {
        const propostaAtivaRes = await pool.query(
          `SELECT id_mensagem,
                  LOWER(COALESCE(dados_proposta::jsonb->>'status', 'pendente')) AS status_proposta
           FROM mensagens_chat
           WHERE id_pedido = $1
             AND id_remetente = $2
             AND tipo_mensagem = 'proposta'
             AND LOWER(COALESCE(dados_proposta::jsonb->>'status', 'pendente')) NOT IN ('recusada', 'cancelada')
           ORDER BY id_mensagem DESC
           LIMIT 1;`,
          [id_pedido, id_remetente]
        );

        if (propostaAtivaRes.rows.length > 0) {
          const statusAtual = propostaAtivaRes.rows[0].status_proposta;
          const msgErro =
            statusAtual === 'aceita'
              ? 'Já existe um orçamento aceito para este pedido.'
              : 'Você já possui um orçamento aguardando resposta do cliente. Só é possível enviar um novo orçamento se o anterior for recusado.';

          return res.status(400).json({ error: msgErro, erro: msgErro });
        }
      }

      // Regra de negócio 2: bloqueia proposta de prova apenas se já houver uma pendente ou se o pedido já estiver "Aguardando Prova"
      if (tipo_mensagem === 'proposta_prova') {
        const provaPendenteRes = await pool.query(
          `SELECT id_mensagem
           FROM mensagens_chat
           WHERE id_pedido = $1
             AND id_costureira = $2
             AND tipo_mensagem = 'proposta_prova'
             AND LOWER(COALESCE(dados_proposta::jsonb->>'status', 'pendente')) = 'pendente'
           ORDER BY id_mensagem DESC
           LIMIT 1;`,
          [id_pedido, idCostureiraSala]
        );

        const statusPedidoAtual = String(
          osAtiva?.status_kanban || pedido?.status_pedido || ''
        ).toLowerCase();

        if (statusPedidoAtual === 'aguardando prova') {
          const msgErro = 'Já existe uma prova agendada para este pedido (status: Aguardando Prova).';
          return res.status(400).json({ error: msgErro, erro: msgErro });
        }

        if (provaPendenteRes.rows.length > 0) {
          const msgErro = 'Já existe uma proposta de agendamento de prova aguardando resposta do cliente.';
          return res.status(400).json({ error: msgErro, erro: msgErro });
        }
      }

      const textoFinal = (conteudo || '').trim() || '📷 Foto enviada';

      let dadosPropostaTratados = dados_proposta;
      if (tipo_mensagem === 'proposta' || tipo_mensagem === 'proposta_prova') {
        const objDados =
          typeof dados_proposta === 'string'
            ? JSON.parse(dados_proposta || '{}')
            : (dados_proposta ? { ...dados_proposta } : {});
        if (!objDados.status) {
          objDados.status = 'pendente';
        }
        objDados.idCostureira = idCostureiraSala;
        dadosPropostaTratados = objDados;
      }

      const novaMensagem = await MensagemChatModel.criar({
        id_pedido,
        id_remetente,
        id_costureira: idCostureiraSala,
        conteudo: textoFinal,
        tipo_mensagem: tipo_mensagem || (anexo_imagem ? 'imagem' : 'texto'),
        dados_proposta: dadosPropostaTratados,
        valor_proposta: valor_proposta || null,
        prazo_proposta: prazo_proposta || null,
        valor_entrada: valor_entrada || 0,
        anexo_imagem: anexo_imagem || null
      });

      const idDestinatario = Number(id_remetente) === idCliente ? idCostureiraSala : idCliente;

      if (idDestinatario) {
        const tipoNotif = tipo_mensagem === 'proposta' || tipo_mensagem === 'proposta_prova' ? 'proposta' : 'chat';
        const tituloNotif =
          tipo_mensagem === 'proposta'
            ? 'Nova Proposta Recebida'
            : tipo_mensagem === 'proposta_prova'
              ? 'Agendamento de Prova Recebido'
              : 'Nova Mensagem no Chat';

        dispararNotificacao({
          idUsuario: idDestinatario,
          titulo: tituloNotif,
          mensagem: textoFinal,
          tipo: tipoNotif,
          idPedido: id_pedido,
          forcarWhatsapp: false
        }).catch((err) => console.error('Erro assíncrono ao notificar chat:', err.message));
      }

      return res.status(201).json({
        message: 'Mensagem enviada com sucesso!',
        mensagem: 'Mensagem enviada com sucesso!',
        id_mensagem: novaMensagem.id_mensagem,
        item: novaMensagem,
        ...novaMensagem
      });
    } catch (error) {
      if (next) return next(error);
      return res.status(500).json({ error: error.message });
    }
  }

  static async listar(req, res, next) {
    try {
      const id_pedido = req.params.idPedido || req.params.id_pedido;
      const idUsuarioLeitor = Number(req.query.id_usuario || req.query.idUsuario || req.usuarioId || 0);
      let idCostureira = Number(req.query.id_costureira || req.query.idCostureira || 0) || null;

      // Se não veio na query e quem está lendo não é o cliente, assume que é a própria costureira
      if (!idCostureira && idUsuarioLeitor && id_pedido) {
        const pedido = await PedidoModel.buscarPorId(id_pedido);
        if (pedido && Number(pedido.id_cliente) !== idUsuarioLeitor) {
          idCostureira = idUsuarioLeitor;
        }
      }

      if (idUsuarioLeitor && id_pedido) {
        Promise.all([
          MensagemChatModel.marcarComoLidas(id_pedido, idUsuarioLeitor, idCostureira),
          typeof notificacaoModel.marcarComoLidasPorPedido === 'function'
            ? notificacaoModel.marcarComoLidasPorPedido(idUsuarioLeitor, id_pedido)
            : Promise.resolve()
        ]).catch((errLeitura) => {
          console.error('Aviso ao marcar mensagens/notificações como lidas:', errLeitura.message);
        });
      }

      const mensagens = await MensagemChatModel.listarPorPedido(id_pedido, idCostureira);
      return res.status(200).json(mensagens);
    } catch (error) {
      if (next) return next(error);
      return res.status(500).json({ error: error.message });
    }
  }

  static async listarConversasDoUsuario(req, res) {
    try {
      const { idUsuario } = req.params;
      const conversas = await MensagemChatModel.buscarConversasUsuario(idUsuario);
      return res.status(200).json(conversas);
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  }
}

module.exports = MensagemChatController;