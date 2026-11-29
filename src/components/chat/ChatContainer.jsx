import React, { useState } from 'react';
import { useChatPedido } from './hooks/useChatPedido';
import ChatMessageList from './ChatMessageList';
import ChatSidebar from './ChatSidebar';
import ModalProposta from './ModalProposta';
import ModalProva from './ModalProva';
import ModalMedidas from './ModalMedidas';
import ModalAvaliacao from './ModalAvaliacao';
import ModalConfirmacaoChat from './ModalConfirmacaoChat';

function ChatContainer({ pedido, usuario, idCostureira, onVoltar, onNavigate }) {
  const chat = useChatPedido({ pedido, usuario, idCostureiraProp: idCostureira });

  const [modais, setModais] = useState({
    proposta: false,
    prova: false,
    medidas: false,
    avaliacao: false,
    propostaAceitar: null,
    cancelarProva: false,
    confirmarEntrega: false,
    cancelarPedido: false
  });

  const abrirModal = (nome, valor = true) => setModais((prev) => ({ ...prev, [nome]: valor }));
  const fecharModal = (nome) => setModais((prev) => ({ ...prev, [nome]: nome === 'propostaAceitar' ? null : false }));

  const statusEfetivo = chat.bloqueadoOutraCostureira
    ? 'Fechado com outra profissional'
    : chat.orcamentoAtual.status;

  const codigoExibir = chat.codigoAtendimento || chat.idPedido;

  return (
    <div style={{ maxWidth: '1150px', margin: '0 auto', padding: '20px' }}>
      {onVoltar && (
        <div style={{ marginBottom: '15px' }}>
          <button
            type="button"
            onClick={onVoltar}
            style={{
              background: '#fff',
              color: '#3E2445',
              border: '1px solid #D8C7DA',
              borderRadius: '8px',
              padding: '8px 14px',
              fontWeight: 'bold',
              fontSize: '13px',
              cursor: 'pointer'
            }}
          >
            ← Voltar para Conversas
          </button>
        </div>
      )}

      {chat.bloqueadoOutraCostureira && (
        <div
          style={{
            background: '#FFF8E1',
            border: '1px solid #FFE082',
            borderLeft: '4px solid #F57C00',
            color: '#6D4C41',
            padding: '12px 16px',
            borderRadius: '8px',
            marginBottom: '16px',
            fontSize: '13.5px',
            lineHeight: '1.45'
          }}
        >
          <strong>Pedido fechado com outra costureira:</strong> a cliente aprovou o orçamento de outra profissional para este pedido. Esta conversa permanece disponível apenas para consulta do histórico.
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(290px, 1fr)', gap: '20px', alignItems: 'start' }}>
        <ChatMessageList
          mensagens={chat.mensagens}
          idUsuario={chat.idUsuario}
          idPedido={codigoExibir}
          tituloChat={chat.tituloChat}
          statusPedido={statusEfetivo}
          bloqueado={chat.bloqueadoOutraCostureira}
          isCostureira={chat.isCostureira}
          onEnviarMensagem={chat.acoes.enviarMensagem}
          onAceitarProposta={(dadosProposta, idRemetenteProposta) =>
            abrirModal('propostaAceitar', {
              dadosProposta,
              idRemetenteProposta: idRemetenteProposta || chat.idCostureiraChat
            })
          }
          onRecusarProposta={chat.acoes.recusarProposta}
          onAceitarProva={chat.acoes.aceitarProva}
          onRecusarProva={chat.acoes.recusarProva}
        />

        <ChatSidebar
          orcamentoAtual={{ ...chat.orcamentoAtual, status: statusEfetivo }}
          statusPagamento={chat.statusPagamento}
          isCostureira={chat.isCostureira}
          idCostureiraPedido={chat.idCostureiraChat}
          costureiraNome={
            chat.bloqueadoOutraCostureira
              ? (chat.nomeCostureiraResponsavel || chat.costureiraNome)
              : chat.costureiraNome
          }
          clienteNome={chat.clienteNome}
          medidas={chat.medidas}
          pedido={chat.pedidoDados}
          idPedido={codigoExibir}
          jaAvaliado={chat.jaAvaliado}
          provaAgendada={chat.provaComLocalFallback}
          temProvaPendente={chat.temProvaPendente}
          temPropostaAtiva={chat.temPropostaAtiva}
          onOpenProposta={() => abrirModal('proposta')}
          onOpenProva={() => abrirModal('prova')}
          onCancelarProva={() => abrirModal('cancelarProva')}
          onConcluirServico={chat.acoes.concluirServico}
          onConfirmarEntrega={() => abrirModal('confirmarEntrega')}
          onOpenAvaliacao={() => abrirModal('avaliacao')}
          onCancelarPedido={() => abrirModal('cancelarPedido')}
          onOpenMedidas={() => abrirModal('medidas')}
          onAlterarPagamento={chat.acoes.alterarPagamento}
          onNavigate={onNavigate}
        />
      </div>

      {/* Modais */}
      {modais.proposta && !chat.bloqueadoOutraCostureira && (
        <ModalProposta
          onClose={() => fecharModal('proposta')}
          onEnviarProposta={async (dados) => {
            await chat.acoes.enviarProposta(dados);
            fecharModal('proposta');
          }}
          prazoDesejadoCliente={chat.pedidoDados?.prazo_desejado || chat.pedidoDados?.prazoDesejado}
          horarioLimiteCliente={chat.pedidoDados?.horario_limite || chat.pedidoDados?.horarioLimite}
        />
      )}

      {modais.prova && !chat.bloqueadoOutraCostureira && (
        <ModalProva
          onClose={() => fecharModal('prova')}
          onEnviarProva={async (dados) => {
            await chat.acoes.enviarPropostaProva(dados);
            fecharModal('prova');
          }}
          enderecoPadrao={chat.costureiraEndereco}
        />
      )}

      {modais.medidas && (
        <ModalMedidas
          medidas={chat.medidas}
          onClose={() => fecharModal('medidas')}
          onSalvar={async (novasMedidas) => {
            await chat.acoes.salvarMedidas(novasMedidas);
            fecharModal('medidas');
          }}
        />
      )}

      {modais.avaliacao && !chat.bloqueadoOutraCostureira && (
        <ModalAvaliacao
          idOrdemServico={chat.idOrdemServicoAvaliacao}
          idPedido={chat.idPedido}
          idAvaliador={chat.idUsuario}
          idAvaliado={chat.idCostureiraChat}
          onClose={() => fecharModal('avaliacao')}
          onSucesso={() => {
            chat.setJaAvaliado(true);
            fecharModal('avaliacao');
          }}
        />
      )}

      {modais.propostaAceitar && !chat.bloqueadoOutraCostureira && (
        <ModalConfirmacaoChat
          titulo="Confirmar Aprovação de Orçamento"
          mensagem="Ao aceitar este orçamento, o contrato será fechado com esta profissional e as propostas de outras costureiras para este pedido serão recusadas automaticamente."
          textoConfirmar="Aceitar Orçamento"
          corConfirmar="#2E7D32"
          onClose={() => fecharModal('propostaAceitar')}
          onConfirmar={async () => {
            const { dadosProposta, idRemetenteProposta } = modais.propostaAceitar;
            await chat.acoes.aceitarProposta(dadosProposta, idRemetenteProposta);
            fecharModal('propostaAceitar');
          }}
        />
      )}

      {modais.cancelarProva && (
        <ModalConfirmacaoChat
          titulo="Cancelar Agendamento de Prova"
          mensagem="Tem certeza que deseja cancelar a prova agendada? O pedido voltará para 'Em Produção'."
          exibirCampoObservacao
          placeholderObservacao="Motivo do cancelamento da prova (opcional)..."
          textoConfirmar="Cancelar Prova"
          corConfirmar="#C62828"
          onClose={() => fecharModal('cancelarProva')}
          onConfirmar={async (obs) => {
            await chat.acoes.cancelarProva(obs);
            fecharModal('cancelarProva');
          }}
        />
      )}

      {modais.confirmarEntrega && (
        <ModalConfirmacaoChat
          titulo="Confirmar Recebimento da Peça"
          mensagem="Confirma que recebeu a peça concluída e que o serviço foi finalizado?"
          textoConfirmar="Confirmar Recebimento"
          corConfirmar="#2E7D32"
          onClose={() => fecharModal('confirmarEntrega')}
          onConfirmar={async () => {
            await chat.acoes.confirmarEntrega();
            fecharModal('confirmarEntrega');
            if (!chat.jaAvaliado) abrirModal('avaliacao');
          }}
        />
      )}

      {modais.cancelarPedido && (
        <ModalConfirmacaoChat
          titulo={chat.isCostureira ? 'Cancelar / Desistir do Pedido' : 'Cancelar Pedido'}
          mensagem="Tem certeza que deseja cancelar este pedido? Esta ação encerrará o serviço em andamento."
          exibirCampoObservacao
          placeholderObservacao="Informe o motivo do cancelamento (opcional)..."
          textoConfirmar="Confirmar Cancelamento"
          corConfirmar="#C62828"
          onClose={() => fecharModal('cancelarPedido')}
          onConfirmar={async (obs) => {
            await chat.acoes.cancelarPedido(obs);
            fecharModal('cancelarPedido');
          }}
        />
      )}
    </div>
  );
}

export default ChatContainer;